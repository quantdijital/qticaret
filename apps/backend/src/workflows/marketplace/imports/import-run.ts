import type { MedusaContainer } from "@medusajs/framework/types"
import { errorSummary, logger } from "../../../lib/logging"
import { FetchPace } from "../../../lib/migration/fetch-pace"
import { codeKey, codeSpellings } from "../../../lib/marketplaces/import/matching"
import { ITEM_ATTEMPTS_MAX, ITEM_CLAIM_STALE_MS } from "../../../lib/marketplaces/import/types"
import type { ImportError, ImportWarning } from "../../../lib/marketplaces/import/types"
import { DEFAULT_MARKET } from "../../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../../lib/marketplaces/types"
import { productAllowance } from "../../../lib/plan-limits"
import { marketplaceOf } from "../listings-context"
import { createFromItem } from "./create"
import type { WorkContext } from "./create"
import { linkFromItem } from "./link"
import { ItemFailure } from "./outcome"
import type { ItemOutcome } from "./outcome"
import { reportRun } from "./report"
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

/** Its listing keys all on the channel already, on one product of ours: made by an earlier try. */
async function alreadyAdopted(work: WorkContext, item: ItemRow): Promise<string | null> {
  const raw = itemVariants(item.variants).flatMap((each) => each.listing_key ?? [])
  const keys = new Set(raw.flatMap((each) => codeKey(each) ?? []))
  if (keys.size === 0) {
    return null
  }
  const found = await marketplaceOf(work.container).listMarketplaceListings(
    {
      channel: work.channel,
      market: DEFAULT_MARKET,
      remote_key: [...new Set(raw.flatMap((each) => codeSpellings(each)))],
    },
    { select: ["product_id", "remote_key"], take: null }
  )
  const rows = found.filter((row) => keys.has(codeKey(row.remote_key) ?? ""))
  const products = new Set(rows.map((row) => row.product_id))
  const [only] = products
  // Every key a create writes, or any a link wrote (a link may leave some unmatched)
  const whole = item.action === "create" ? rows.length >= keys.size : rows.length > 0
  return products.size === 1 && whole && only ? only : null
}

async function workItem(work: WorkContext, item: ItemRow): Promise<ItemOutcome> {
  const earlier = await alreadyAdopted(work, item)
  if (earlier) {
    return { product_id: earlier, warnings: [] }
  }
  return item.action === "create" ? createFromItem(work, item) : linkFromItem(work, item)
}

async function settle(
  container: Container,
  id: string,
  outcome:
    | { product_id: string; warnings: ImportWarning[] }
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
        }),
  } as never)
}

export async function runImport(
  container: Container,
  channel: MarketplaceChannelName,
  runId: string,
  origin: { job_id: string | null; actor_id: string | null },
  beat: () => Promise<void>
): Promise<"done" | "cancelled"> {
  const run = await readRun(container, channel, runId)
  if (run.status !== "importing") {
    return run.status === "cancelled" ? "cancelled" : "done"
  }
  const work: WorkContext = {
    container,
    channel,
    options: optionsOf(run.options),
    taxonomy: newTaxonomy(channel),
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
