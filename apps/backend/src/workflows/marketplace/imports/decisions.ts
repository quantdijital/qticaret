import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { ConflictError, ValidationError } from "../../../lib/errors"

import type {
  ImportAction,
  ImportDecision,
  ImportItemStatus,
  ImportWarning,
} from "../../../lib/marketplaces/import/types"
import type { MarketplaceChannelName } from "../../../lib/marketplaces/types"
import { marketplaceOf } from "../listings-context"
import { underChannelLock } from "../locks"
import { ITEM_FIELDS, itemVariants, itemView, readRun } from "./runs"
import type { ItemRow } from "./runs"

type Container = Pick<MedusaContainer, "resolve">

/**
 * The shop's review (the panel contract §4–5): the run's items listed
 * with filters and a search, and its choices written in bulk. A link to a
 * product the shop names is one item at a time; a link without one only
 * restores what the scan found. Never on an item made already.
 */

export interface ItemQuery {
  decision?: ImportDecision
  status?: ImportItemStatus
  action?: ImportAction | "unresolved"
  warning?: ImportWarning
  q?: string
  limit: number
  offset: number
}

/** Items a warning filter reads at most (their ids go into one query). */
const WARNED_MAX = 20_000

/** `%`, `_` and `\` matched as themselves. */
const likeOf = (q: string) => `%${q.replace(/[\\%_]/g, (char) => `\\${char}`)}%`

export async function listItems(
  container: Container,
  channel: MarketplaceChannelName,
  runId: string,
  query: ItemQuery
) {
  await readRun(container, channel, runId)
  const q = query.q?.trim().toLocaleLowerCase("tr")
  // A warning is inside the items' JSON: its ids read first (bounded: one query's parameters)
  const warned = query.warning
    ? await marketplaceOf(container).importItemsWithWarning(runId, query.warning, WARNED_MAX)
    : null
  if (warned !== null && warned.length === 0) {
    return { items: [], count: 0 }
  }
  const filters = {
    run_id: runId,
    ...(warned ? { id: warned } : {}),
    ...(query.decision ? { decision: query.decision } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.action === "unresolved"
      ? { action: null }
      : query.action
        ? { action: query.action }
        : {}),
    ...(q ? { search: { $ilike: likeOf(q) } } : {}),
  }
  const [rows, count] = await marketplaceOf(container).listAndCountMarketplaceImportItems(filters, {
    select: [...ITEM_FIELDS],
    order: { created_at: "ASC", id: "ASC" },
    take: query.limit,
    skip: query.offset,
  })
  return { items: (rows as ItemRow[]).map(itemView), count }
}

export interface DecisionInput {
  ids: string[]
  action: ImportAction
  target_product_id?: string | undefined
}

/** The product the scan met every code on (a `link` decision's own target). */
const scannedTarget = (item: ItemRow): string | null =>
  itemVariants(item.variants).find((variant) => variant.match)?.match?.product_id ?? null

async function assertProduct(container: Container, id: string) {
  const [found] = await container
    .resolve(Modules.PRODUCT)
    .listProducts({ id }, { select: ["id"], take: 1 })
  if (!found) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.import_target_not_found")
  }
}

export async function updateDecisions(
  container: Container,
  channel: MarketplaceChannelName,
  runId: string,
  input: DecisionInput
) {
  return underChannelLock(
    container,
    channel,
    "imports",
    async () => {
      const run = await readRun(container, channel, runId)
      if (run.status !== "ready" && run.status !== "done") {
        throw new ConflictError("marketplaces.import_not_editable")
      }
      const ids = [...new Set(input.ids)]
      const marketplace = marketplaceOf(container)
      const items = (await marketplace.listMarketplaceImportItems(
        { run_id: runId, id: ids },
        { select: [...ITEM_FIELDS], take: null }
      )) as ItemRow[]
      if (items.length !== ids.length) {
        throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.import_item_not_found")
      }
      if (items.some((item) => item.status === "done")) {
        throw new ConflictError("marketplaces.import_not_editable")
      }
      const target = input.target_product_id
      if (input.action === "link" && target !== undefined) {
        if (ids.length !== 1) {
          throw new ValidationError("marketplaces.import_target_single", { field: "ids" })
        }
        await assertProduct(container, target)
      }
      if (
        input.action === "link" &&
        target === undefined &&
        items.some((item) => item.decision !== "link")
      ) {
        throw new ValidationError("marketplaces.import_target_required", {
          field: "target_product_id",
        })
      }
      if (
        input.action === "create" &&
        items.some((item) => item.reason_code === "already_linked")
      ) {
        throw new ValidationError("marketplaces.import_action_invalid", { field: "action" })
      }
      const updates = items.map((item) => ({
        id: item.id,
        action: input.action,
        status: input.action === "skip" ? ("skipped" as const) : ("pending" as const),
        target_product_id:
          input.action === "link" ? (target ?? scannedTarget(item)) : item.target_product_id,
        error_code: null,
        attempts: 0,
        claimed_at: null,
      }))
      await marketplace.updateMarketplaceImportItems(updates as never)
      const changed = (await marketplace.listMarketplaceImportItems(
        { id: ids },
        { select: [...ITEM_FIELDS], take: null }
      )) as ItemRow[]
      return { updated: changed.length, items: changed.map(itemView) }
    },
    5,
    60
  )
}
