import type { MedusaContainer } from "@medusajs/framework/types"
import { errorSummary, logger } from "../../lib/logging"
import type { MarketplaceAdapter, RemoteOrder } from "../../lib/marketplaces/adapter"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { noteCallFailed, noteCallWorked } from "./core"
import { reportIssues } from "./issues"
import { marketplaceOf } from "./listings-context"
import { underChannelLock } from "./locks"
import { MAX_IMPORT_ATTEMPTS, noteAttempt, staleClaimBefore } from "./orders-attempts"
import type { OrderContext } from "./orders-import"
import { refreshOpenOrders } from "./orders-refresh"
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
  /**
   * The window read whole: no page left, no order failed, the budget not run
   * out (each lowers `windowEnd`). A stock send waits for it (review O1).
   * Set before the pending orders are retried, on purpose: a retry is an
   * order already known whose import keeps failing (its own issue rings);
   * counting it would hold the channel's stock for as long as it fails.
   */
  complete: boolean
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

/** A run starts no order past this: the orders lock (10 min) outlives it (review C2). */
export const RUN_BUDGET_MS = 7 * 60 * 1000

interface Run {
  context: OrderContext
  adapter: MarketplaceAdapter
  result: PollResult
  /** Epoch ms: no order is started after it. */
  deadline: number
  /** Epoch ms: where the next read starts again (a failed order, an unread range). */
  windowEnd: number
}

const changedAt = (pkg: RemoteOrder) => (pkg.updatedAt ?? pkg.createdAt).getTime()

/**
 * One pass over a window, page by page: each page applied before the next
 * is read (review D4: a pass never holds fifty pages at once). `stopped`
 * when the budget ran out; `latest` the last change applied.
 */
async function runPass(
  run: Run,
  since: Date,
  until: Date
): Promise<{ truncated: boolean; latest: number; stopped: boolean; readUntil?: number }> {
  const fetch = run.adapter.fetchOrders?.bind(run.adapter)
  let latest = 0
  if (!fetch) {
    return { truncated: false, latest, stopped: false }
  }
  let cursor: string | undefined
  let truncated = false
  let readUntil: number | undefined
  for (let page = 0; page < MAX_PAGES; page++) {
    if (Date.now() > run.deadline) {
      return { truncated: true, latest, stopped: true }
    }
    const answer = await fetch(
      { market: DEFAULT_MARKET },
      { since, until, ...(cursor ? { cursor } : {}) }
    )
    run.result.packages += answer.items.length
    const groups = byOrder(answer.items)
    for (const [index, group] of groups.entries()) {
      // The budget is checked before each order, not each page: a page of 200 never outlives the lock (C2)
      if (Date.now() > run.deadline) {
        // What this page did not apply is read again next time
        run.windowEnd = Math.min(run.windowEnd, ...groups.slice(index).flat().map(changedAt))
        return { truncated: true, latest, stopped: true }
      }
      try {
        await applyOrder(run.context, group)
        run.result.orders++
      } catch (error) {
        run.result.failed++
        run.windowEnd = Math.min(run.windowEnd, ...group.map(changedAt))
        logger.warn({
          event: "marketplaces.order_apply_failed",
          channel: run.context.channel,
          err: errorSummary(error),
        })
      }
      latest = Math.max(latest, ...group.map((item) => item.updatedAt?.getTime() ?? 0))
    }
    truncated = answer.truncated
    // The adapter cut a long window and read it whole: the next pass starts at the cut (O3)
    readUntil = answer.readUntil && !answer.cursor ? answer.readUntil.getTime() : undefined
    cursor = answer.cursor
    if (!cursor) {
      break
    }
  }
  return {
    truncated: truncated || cursor !== undefined,
    latest,
    stopped: false,
    ...(readUntil !== undefined && cursor === undefined ? { readUntil } : {}),
  }
}

/** Orders waiting for "elle eşle" or a failed import read again, every package of them (review O1). */
async function retryPending(run: Run): Promise<void> {
  const { context, adapter, result } = run
  const read = adapter.getOrderPackages
    ? adapter.getOrderPackages.bind(adapter)
    : adapter.getOrder
      ? async (market: { market: string }, number: string) => {
          const one = await adapter.getOrder?.(market, number)
          return one ? [one] : []
        }
      : null
  if (!read) {
    return
  }
  // A dead run's `importing` row too (C1-2); a failed one only once its wait is over
  const rows = await marketplaceOf(context.container).ordersToRetry(context.channel, {
    staleBefore: staleClaimBefore(),
    maxAttempts: MAX_IMPORT_ATTEMPTS,
    take: UNMATCHED_RETRIES,
  })
  for (const row of rows) {
    if (Date.now() > run.deadline) {
      return
    }
    try {
      const packages = await read({ market: DEFAULT_MARKET }, row.remote_order_number)
      if (packages.length > 0) {
        await applyOrder(context, packages)
      } else {
        // Out of the marketplace's reach (its default range): counted, so the list moves on;
        // a dead import is no longer `importing` (delta D4)
        await noteAttempt(context, row, row.state === "importing")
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
  at: Date = new Date(),
  budgetMs: number = RUN_BUDGET_MS
): Promise<PollResult> {
  const result: PollResult = { packages: 0, orders: 0, failed: 0, complete: true }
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
  const run: Run = {
    context: { container, channel, listingKey: capabilities.listingKey, at },
    adapter,
    result,
    deadline: Date.now() + budgetMs,
    // A failed order is read again next time: the window ends before its change
    windowEnd: at.getTime(),
  }
  try {
    let read = false
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      const { truncated, latest, stopped, readUntil } = await runPass(run, since, at)
      if (stopped) {
        // Out of time: the next run reads on from the last change applied
        run.windowEnd = Math.min(run.windowEnd, Math.max(latest, since.getTime()))
        read = true
        break
      }
      if (!truncated) {
        read = true
        break
      }
      // Past the last change read; a cut window with nothing in it moves on by a day
      since = new Date(
        readUntil !== undefined
          ? Math.max(readUntil, latest)
          : latest > since.getTime()
            ? latest
            : since.getTime() + DAY_MS
      )
      if (since >= at) {
        read = true
        break
      }
    }
    if (!read) {
      // Still cut after the last pass: what is unread is read next time (review O4)
      run.windowEnd = Math.min(run.windowEnd, since.getTime())
    }
  } catch (error) {
    await noteCallFailed(container, channel, error, at)
    throw error
  }
  await noteCallWorked(container, channel, at)
  result.complete = run.windowEnd === at.getTime()
  await retryPending(run)
  await refreshOpenOrders(run.context, adapter, run.deadline, result)
  await marketplace.updateMarketplaceChannels({
    id: row.id,
    last_order_window_end: new Date(run.windowEnd),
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
