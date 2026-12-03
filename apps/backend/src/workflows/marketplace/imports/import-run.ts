import type { Knex } from "@medusajs/framework/mikro-orm/knex"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { errorSummary, logger } from "../../../lib/logging"
import { FetchPace } from "../../../lib/migration/fetch-pace"
import { codeKey, codeSpellings } from "../../../lib/marketplaces/import/matching"
import {
  ITEM_ATTEMPTS_MAX,
  ITEM_CLAIM_STALE_MS,
  scanIsStale,
} from "../../../lib/marketplaces/import/types"
import type {
  ImportError,
  ImportWarning,
  ItemVariant,
} from "../../../lib/marketplaces/import/types"
import { DEFAULT_MARKET } from "../../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../../lib/marketplaces/types"
import { productAllowance } from "../../../lib/plan-limits"
import { marketplaceOf } from "../listings-context"
import { resumeContentBaseline } from "./baseline"
import { createFromItem } from "./create"
import type { WorkContext } from "./create"
import { linkFromItem } from "./link"
import { ItemFailure } from "./outcome"
import type { ItemOutcome } from "./outcome"
import { giveUpRun, reportRun } from "./report"
import { ITEM_FIELDS, itemVariants, optionsOf, readRun, touchRun } from "./runs"
import type { ItemRow } from "./runs"
import { newTaxonomy } from "./taxonomy"

type Container = Pick<MedusaContainer, "resolve">

/**
 * The import (adr/0092 Ek 2026-12-03 §4): the run's chosen items worked
 * one at a time, each claimed so two jobs never work one, tried at most
 * `ITEM_ATTEMPTS_MAX` times (a job that died on it counts), its outcome
 * kept on the item. A cancel stops after the item in hand (the rest stay
 * pending). New products stop at the package's limit. At the end, the
 * issues and the bell.
 */

/**
 * A product of ours an earlier try of this group made (review D2): by its
 * mark (`metadata.marketplace_import`, the channel and the group's key,
 * whatever run), for an item with no listing key to find it by.
 */
async function madeBefore(work: WorkContext, item: ItemRow): Promise<string | null> {
  const knex = work.container.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION)
  const found = await knex.raw<{ rows: { id: string }[] }>(
    `SELECT id FROM product
      WHERE deleted_at IS NULL
        AND metadata -> 'marketplace_import' ->> 'channel' = ?
        AND metadata -> 'marketplace_import' ->> 'group_key' = ?
      ORDER BY created_at
      LIMIT 1`,
    [work.channel, item.remote_key.slice(0, 200)]
  )
  return found.rows[0]?.id ?? null
}

/**
 * Its listing keys all on the channel already, on one product of ours:
 * made by an earlier try. `held`: those listings wait for the shop's
 * stock choice still (the earlier try's warning is said again).
 * Exported for its unit test.
 */
export async function alreadyAdopted(
  work: WorkContext,
  item: ItemRow
): Promise<{ product_id: string; held: boolean } | null> {
  const raw = itemVariants(item.variants).flatMap((each) => each.listing_key ?? [])
  const keys = new Set(raw.flatMap((each) => codeKey(each) ?? []))
  if (keys.size === 0) {
    // A link to the very product an earlier import made of it is that product (walk defect 3)
    const made = await madeBefore(work, item)
    const same = item.action === "create" || (made !== null && made === item.target_product_id)
    return made && same ? { product_id: made, held: false } : null
  }
  const found = await marketplaceOf(work.container).listMarketplaceListings(
    {
      channel: work.channel,
      market: DEFAULT_MARKET,
      remote_key: [...new Set(raw.flatMap((each) => codeSpellings(each)))],
    },
    { select: ["product_id", "remote_key", "status", "zero_guard"], take: null }
  )
  const rows = found.filter((row) => keys.has(codeKey(row.remote_key) ?? ""))
  const products = new Set(rows.map((row) => row.product_id))
  const [only] = products
  // Every key a create writes, or any a link wrote (a link may leave some unmatched)
  const whole = item.action === "create" ? rows.length >= keys.size : rows.length > 0
  if (products.size !== 1 || !whole || !only) {
    return null
  }
  return {
    product_id: only,
    held: rows.some((row) => row.status === "draft" && row.zero_guard),
  }
}

async function workItem(work: WorkContext, item: ItemRow): Promise<ItemOutcome> {
  const earlier = await alreadyAdopted(work, item)
  if (earlier) {
    // Stopped after its product was made, before its baseline: the listings get it now (D2)
    await resumeContentBaseline(work.container, work.channel, earlier.product_id).catch(
      (error: unknown) => {
        logger.warn({
          event: "marketplaces.import_baseline_failed",
          channel: work.channel,
          item: item.id,
          err: errorSummary(error),
        })
      }
    )
    const keyless = itemVariants(item.variants).some((each) => codeKey(each.listing_key) === null)
    return {
      product_id: earlier.product_id,
      warnings: [
        ...(earlier.held ? ["stock_mismatch" as const] : []),
        ...(keyless ? ["listing_unlinked" as const] : []),
      ],
    }
  }
  return item.action === "create" ? createFromItem(work, item) : linkFromItem(work, item)
}

async function settle(
  container: Container,
  id: string,
  outcome:
    | { product_id: string; warnings: ImportWarning[]; variants?: ItemVariant[] }
    | { error: ImportError; warnings: ImportWarning[] }
) {
  await marketplaceOf(container).updateMarketplaceImportItems({
    id,
    claimed_at: null,
    ...("error" in outcome
      ? { status: "failed", error_code: outcome.error, warnings: outcome.warnings }
      : {
          status: "done",
          product_id: outcome.product_id,
          error_code: null,
          warnings: outcome.warnings,
          ...(outcome.variants ? { variants: outcome.variants } : {}),
        }),
  } as never)
}

export async function runImport(
  container: Container,
  channel: MarketplaceChannelName,
  runId: string,
  origin: { job_id: string | null; actor_id: string | null },
  beat: () => Promise<void>
): Promise<"done" | "cancelled" | "failed"> {
  const run = await readRun(container, channel, runId)
  if (run.status !== "importing") {
    return run.status === "cancelled" ? "cancelled" : "done"
  }
  // A scan aged past the limit (a resumed or very long run) pins no stale prices: the run
  // stops, the items not reached stay for a new scan, the adopted ones stay (ORTA-2)
  const stale = async () => {
    if (!scanIsStale(run.scanned_at, new Date())) {
      return false
    }
    await giveUpRun(container, channel, runId, new Date(), "import_scan_stale")
    return true
  }
  if (await stale()) {
    return "failed"
  }
  const options = optionsOf(run.options)
  const work: WorkContext = {
    container,
    channel,
    options,
    taxonomy: newTaxonomy(channel, options.publish),
    pace: new FetchPace(),
    job_id: origin.job_id,
    actor_id: origin.actor_id,
    at: new Date(),
  }
  const marketplace = marketplaceOf(container)
  let allowance = await productAllowance(container)
  await touchRun(container, runId)
  for (;;) {
    if ((await readRun(container, channel, runId)).cancel_requested) {
      const at = new Date()
      await touchRun(container, runId, { status: "cancelled", finished_at: at })
      await reportRun(container, channel, runId, at)
      return "cancelled"
    }
    if (await stale()) {
      return "failed"
    }
    const claimed = await marketplace.claimImportItem(
      runId,
      new Date(Date.now() - ITEM_CLAIM_STALE_MS)
    )
    if (!claimed) {
      break
    }
    const [item] = (await marketplace.listMarketplaceImportItems(
      { id: claimed.id },
      { select: [...ITEM_FIELDS], take: 1 }
    )) as ItemRow[]
    if (!item) {
      continue
    }
    if (claimed.attempts > ITEM_ATTEMPTS_MAX) {
      await settle(container, item.id, { error: "attempts_exhausted", warnings: [] })
    } else if (item.action === "create" && allowance !== null && allowance <= 0) {
      await settle(container, item.id, { error: "plan_limit", warnings: [] })
    } else {
      try {
        work.at = new Date()
        const outcome = await workItem(work, item)
        await settle(container, item.id, outcome)
        if (item.action === "create" && allowance !== null) {
          allowance -= 1
        }
      } catch (error) {
        if (error instanceof ItemFailure) {
          if (error.code === "plan_limit") {
            // Another write took the last places: the other new ones wait too
            allowance = 0
          }
          await settle(container, item.id, { error: error.code, warnings: error.warnings })
        } else {
          logger.warn({
            event: "marketplaces.import_item_failed",
            channel,
            item: item.id,
            err: errorSummary(error),
          })
          await settle(container, item.id, { error: "unknown", warnings: [] })
        }
      }
    }
    await touchRun(container, runId)
    await beat()
  }
  const at = new Date()
  await touchRun(container, runId, { status: "done", finished_at: at })
  await reportRun(container, channel, runId, at)
  return "done"
}
