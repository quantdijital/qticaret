import type { MedusaContainer } from "@medusajs/framework/types"
import { logger } from "../../lib/logging"
import type { MarketplaceAdapter } from "../../lib/marketplaces/adapter"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { marketplaceOf } from "./listings-context"
import { underChannelLock } from "./locks"
import { pollOrders } from "./orders-poll"
import type { PlanStanding } from "./orders-run"
import { readStockBatches } from "./stock-batches"
export { markStockDirty } from "./stock-dirty"
import { syncStockPrice } from "./stock-sync"
import type { StockSyncResult } from "./stock-sync"

type Container = Pick<MedusaContainer, "resolve">

/**
 * When and how a channel's stock and price go (pazaryeri.md §5, §7, §9;
 * adr/0092 §7). Under the channel's stock key:
 * - `active`: the orders are read first under their own key (what the
 *   marketplace sold since the last read is reserved here before stock
 *   goes, else the stock sent would give the sold units back); a failed
 *   read sends nothing this run. Back from a halt, every line is sent again.
 * - `paused`: nothing is sent.
 * - `paused_zero`, `suspended_plan` (its thirty days' grace): 0 once.
 * A run comes every five minutes, or a minute after a stock or price
 * changed here (`stock_dirty_at`, debounced: many changes, one run).
 */

export const STOCK_EVERY_MS = 5 * 60 * 1000
export const STOCK_DEBOUNCE_MS = 60 * 1000
/** The order read before a send gets this long (the stock key outlives the run). */
export const STOCK_ORDERS_BUDGET_MS = 3 * 60 * 1000
const STOCK_LOCK_SECONDS = 15 * 60
/** No batch starts past this from the run's start, well inside the stock key (review D3). */
export const STOCK_SEND_BUDGET_MS = 10 * 60 * 1000
/** How long a send waits for the orders key held by the order job. */
const ORDERS_WAIT_SECONDS = 30

export interface ChannelStockMarks {
  stock_dirty_at: Date | string | null
  stock_synced_at: Date | string | null
}

const time = (value: Date | string | null) => (value ? new Date(value).getTime() : null)

/** Whether the channel's run is due now: five minutes since the last, or a minute after a change. */
export function stockRunDue(marks: ChannelStockMarks, at: Date): boolean {
  const synced = time(marks.stock_synced_at)
  const dirty = time(marks.stock_dirty_at)
  if (synced === null || at.getTime() - synced >= STOCK_EVERY_MS) {
    return true
  }
  return dirty !== null && at.getTime() - dirty >= STOCK_DEBOUNCE_MS
}

/** The channels whose run is due. */
export async function dueStockChannels(
  container: Container,
  at: Date = new Date()
): Promise<Set<MarketplaceChannelName>> {
  const rows = await marketplaceOf(container).listMarketplaceChannels(
    { market: DEFAULT_MARKET, bound_instance: { $ne: null } },
    { select: ["channel", "stock_dirty_at", "stock_synced_at"] }
  )
  return new Set(
    rows.filter((row) => stockRunDue(row, at)).map((row) => row.channel as MarketplaceChannelName)
  )
}

export type StockRunOutcome = "sent" | "paused" | "zeroed" | "held" | "skipped"

export async function runStockPrice(
  container: Container,
  channel: MarketplaceChannelName,
  adapter: MarketplaceAdapter,
  standing: PlanStanding,
  at: Date = new Date()
): Promise<{ outcome: StockRunOutcome; result?: StockSyncResult }> {
  if (!adapter.pushStockPrice || standing === "off") {
    return { outcome: "skipped" }
  }
  return underChannelLock(
    container,
    channel,
    "stock",
    () => stockRun(container, channel, adapter, at),
    1,
    STOCK_LOCK_SECONDS
  )
}

async function stockRun(
  container: Container,
  channel: MarketplaceChannelName,
  adapter: MarketplaceAdapter,
  at: Date
): Promise<{ outcome: StockRunOutcome; result?: StockSyncResult }> {
  const runStart = Date.now()
  const marketplace = marketplaceOf(container)
  const [row] = await marketplace.listMarketplaceChannels(
    { channel, market: DEFAULT_MARKET },
    { take: 1, select: ["id", "state", "stock_halt"] }
  )
  if (!row) {
    return { outcome: "skipped" }
  }
  // Changes from here on bring the next run early again
  await marketplace.updateMarketplaceChannels({ id: row.id, stock_dirty_at: null })
  const batches = await readStockBatches(container, channel, adapter, at)
  if (row.state === "paused") {
    await marketplace.updateMarketplaceChannels({
      id: row.id,
      stock_halt: row.stock_halt ?? "paused",
      stock_synced_at: at,
    })
    return { outcome: "paused" }
  }
  if (row.state === "paused_zero" || row.state === "suspended_plan") {
    if (row.stock_halt === "zeroed") {
      if (batches.refused === 0) {
        await marketplace.updateMarketplaceChannels({ id: row.id, stock_synced_at: at })
        return { outcome: "zeroed" }
      }
      // A line refused since is not zeroed: the halt is lifted until it goes (PR #645
      // verification), kept so even if this run fails; a lasting refusal is tried each run
      await marketplace.updateMarketplaceChannels({ id: row.id, stock_halt: null })
    }
    const result = await syncStockPrice(container, channel, adapter, {
      zero: true,
      at,
      deadline: runStart + STOCK_SEND_BUDGET_MS,
    })
    // Zeroed once all went; lines left past the budget go on the next run
    await marketplace.updateMarketplaceChannels({
      id: row.id,
      ...(result.deferred === 0 ? { stock_halt: "zeroed" as const } : {}),
      stock_synced_at: at,
    })
    return { outcome: "zeroed", result }
  }
  if (row.state !== "active") {
    return { outcome: "skipped" }
  }
  // Sold on the marketplace since the last read: reserved here before any stock goes
  const poll = await underChannelLock(
    container,
    channel,
    "orders",
    () => pollOrders(container, channel, adapter, at, STOCK_ORDERS_BUDGET_MS),
    ORDERS_WAIT_SECONDS
  )
  if (!poll.complete) {
    // An order unread or not applied is not reserved yet: the stock sent would sell it again
    // (review O1). Tried again in a minute; the poll's own issue tells a lasting failure.
    logger.warn({ event: "marketplaces.stock_held", channel, failed: poll.failed })
    await marketplace.updateMarketplaceChannels({ id: row.id, stock_dirty_at: at })
    return { outcome: "held" }
  }
  if (row.stock_halt) {
    // Back from a pause: everything is sent again, whatever its hash
    await marketplace.updateMarketplaceListings({
      selector: { channel, market: DEFAULT_MARKET },
      data: { stock_price_hash: null },
    })
  }
  const result = await syncStockPrice(container, channel, adapter, {
    at,
    deadline: runStart + STOCK_SEND_BUDGET_MS,
  })
  await marketplace.updateMarketplaceChannels({
    id: row.id,
    stock_halt: null,
    stock_synced_at: at,
    // Lines left past the budget come a minute later, not five
    ...(result.deferred > 0 ? { stock_dirty_at: at } : {}),
  })
  return { outcome: "sent", result }
}
