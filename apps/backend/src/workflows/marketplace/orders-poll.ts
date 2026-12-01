import type { MedusaContainer } from "@medusajs/framework/types"
import { errorSummary, logger } from "../../lib/logging"
import type { MarketplaceAdapter, RemoteOrder } from "../../lib/marketplaces/adapter"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { noteCallFailed, noteCallWorked } from "./core"
import { reportIssues } from "./issues"
import { marketplaceOf } from "./listings-context"
import { underChannelLock } from "./locks"
import type { OrderContext } from "./orders-import"
import { applyOrder } from "./orders-sync"

type Container = Pick<MedusaContainer, "resolve">

/**
 * The orders changed since the last read (pazaryeri.md §7
 * `marketplace-orders-poll`), under the channel's orders key: from the end
 * of the last window, less five minutes of overlap (a package changed as
 * the window closed is read again, applied idempotently), to now. A first
 * read looks a day back; a gap past what the marketplace still lists is
 * `import_gap` and read from its oldest. A truncated answer goes on from
 * the last change read. One order's failure is its issue; the rest go on.
 */

export const ORDER_OVERLAP_MS = 5 * 60 * 1000
export const FIRST_LOOKBACK_MS = 24 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
/** Passes a run makes at most (a truncated window asks again). */
const MAX_PASSES = 50
/** Pages one pass follows at most. */
const MAX_PAGES = 60
/** Unmatched orders read again a run. */
const UNMATCHED_RETRIES = 20

export interface PollResult {
  packages: number
  orders: number
  failed: number
}

/** Packages grouped by their order: a split's siblings applied together. */
export function byOrder(packages: readonly RemoteOrder[]): RemoteOrder[][] {
  const groups = new Map<string, RemoteOrder[]>()
  for (const pkg of packages) {
    const group = groups.get(pkg.remoteOrderNumber) ?? []
    group.push(pkg)
    groups.set(pkg.remoteOrderNumber, group)
  }
  return [...groups.values()]
}

async function readPass(
  adapter: MarketplaceAdapter,
  since: Date,
  until: Date
): Promise<{ items: RemoteOrder[]; truncated: boolean }> {
  const fetch = adapter.fetchOrders?.bind(adapter)
  if (!fetch) {
    return { items: [], truncated: false }
  }
  const items: RemoteOrder[] = []
  let cursor: string | undefined
  let truncated = false
  for (let page = 0; page < MAX_PAGES; page++) {
    const answer = await fetch(
      { market: DEFAULT_MARKET },
      { since, until, ...(cursor ? { cursor } : {}) }
    )
    items.push(...answer.items)
    truncated = answer.truncated
    cursor = answer.cursor
    if (!cursor) {
      break
    }
  }
  return { items, truncated: truncated || cursor !== undefined }
}

/** Orders waiting for "elle eşle" read again: a listing matched since lets them in. */
async function retryUnmatched(
  context: OrderContext,
  adapter: MarketplaceAdapter,
  result: PollResult
): Promise<void> {
  if (!adapter.getOrder) {
    return
  }
  const rows = await marketplaceOf(context.container).listMarketplaceOrders(
    { channel: context.channel, market: DEFAULT_MARKET, state: "unmatched" },
    { take: UNMATCHED_RETRIES, select: ["remote_order_number"], order: { updated_at: "ASC" } }
  )
  for (const row of rows) {
    try {
      const remote = await adapter.getOrder({ market: DEFAULT_MARKET }, row.remote_order_number)
      if (remote) {
        await applyOrder(context, [remote])
      }
    } catch (error) {
      result.failed++
      logger.warn({
        event: "marketplaces.order_retry_failed",
        channel: context.channel,
        err: errorSummary(error),
      })
    }
  }
}

export async function pollOrders(
  container: Container,
  channel: MarketplaceChannelName,
  adapter: MarketplaceAdapter,
  at: Date = new Date()
): Promise<PollResult> {
  const result: PollResult = { packages: 0, orders: 0, failed: 0 }
  if (!adapter.fetchOrders) {
    return result
  }
  const capabilities = adapter.capabilities({ market: DEFAULT_MARKET })
  const marketplace = marketplaceOf(container)
  const [row] = await marketplace.listMarketplaceChannels(
    { channel, market: DEFAULT_MARKET },
    { take: 1, select: ["id", "last_order_window_end"] }
  )
  if (!row) {
    return result
  }
  const oldest = new Date(at.getTime() - capabilities.orderHistoryDays * DAY_MS + ORDER_OVERLAP_MS)
  let since = row.last_order_window_end
    ? new Date(new Date(row.last_order_window_end).getTime() - ORDER_OVERLAP_MS)
    : new Date(at.getTime() - FIRST_LOOKBACK_MS)
  if (since < oldest) {
    await reportIssues(
      container,
      channel,
      [
        {
          subject_type: "job",
          subject_id: "orders",
          trigger: "import_gap",
          issue: {
            code: "unknown",
            transient: false,
            text: `${since.toISOString()} – ${oldest.toISOString()}`,
            severity: "warning",
          },
        },
      ],
      at
    )
    since = oldest
  }
  const context = { container, channel, listingKey: capabilities.listingKey, at }
  // A failed order is read again next time: the window ends before its change
  let windowEnd = at
  try {
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      const { items, truncated } = await readPass(adapter, since, at)
      result.packages += items.length
      for (const group of byOrder(items)) {
        try {
          await applyOrder(context, group)
          result.orders++
        } catch (error) {
          result.failed++
          const changed = Math.min(
            ...group.map((pkg) => (pkg.updatedAt ?? pkg.createdAt).getTime())
          )
          windowEnd = new Date(Math.min(windowEnd.getTime(), changed))
          logger.warn({
            event: "marketplaces.order_apply_failed",
            channel,
            err: errorSummary(error),
          })
        }
      }
      if (!truncated) {
        break
      }
      const latest = Math.max(...items.map((item) => item.updatedAt?.getTime() ?? 0), 0)
      // Past the last change read; a cut window with nothing in it moves on by a day
      since = new Date(latest > since.getTime() ? latest : since.getTime() + DAY_MS)
      if (since >= at) {
        break
      }
    }
  } catch (error) {
    await noteCallFailed(container, channel, error, at)
    throw error
  }
  await noteCallWorked(container, channel, at)
  await retryUnmatched(context, adapter, result)
  await marketplace.updateMarketplaceChannels({
    id: row.id,
    last_order_window_end: windowEnd,
    last_order_poll_at: at,
  })
  return result
}

/** The channel's poll under its orders key; held elsewhere, 409 `marketplaces.orders_busy`. */
export const pollOrdersLocked = (
  container: Container,
  channel: MarketplaceChannelName,
  adapter: MarketplaceAdapter,
  waitSeconds = 1
) =>
  underChannelLock(
    container,
    channel,
    "orders",
    () => pollOrders(container, channel, adapter),
    waitSeconds
  )
