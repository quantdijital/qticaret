import { errorSummary, logger } from "../../lib/logging"
import type { MarketplaceAdapter, PackageStage } from "../../lib/marketplaces/adapter"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import { marketplaceOf } from "./listings-context"
import type { OrderContext } from "./orders-import"
import { applyOrder } from "./orders-sync"

/**
 * The open orders read again one by one (PR #652 review O3), on a channel
 * whose order list is not known to filter by the last change
 * (`orderQueryByUpdate` false, N11): a cancel or a carrier's move on an
 * order made weeks ago would never show in the window. Each run reads a
 * few (`OPEN_REFRESH_TAKE`), rotating through the open packages by the
 * poll's round, so every open order is read within a bounded number of
 * runs; the channel's rate bucket spends the calls, the run's deadline
 * stops it. A failure is logged and left for the next round.
 */

/** Orders read again per run at most. */
export const OPEN_REFRESH_TAKE = 20

/** Still moving on the marketplace: what a later read may change. */
export const OPEN_STAGES: readonly PackageStage[] = [
  "awaiting",
  "created",
  "picking",
  "invoiced",
  "shipped",
  "unknown",
]

/** A run's round: the poll runs every few minutes, each round reads the next slice. */
const ROUND_MS = 5 * 60 * 1000

export async function refreshOpenOrders(
  context: OrderContext,
  adapter: MarketplaceAdapter,
  deadline: number,
  result: { failed: number }
): Promise<number> {
  const read = adapter.getOrderPackages?.bind(adapter)
  if (!read || adapter.capabilities({ market: DEFAULT_MARKET }).orderQueryByUpdate) {
    return 0
  }
  const marketplace = marketplaceOf(context.container)
  const filters = {
    channel: context.channel,
    market: DEFAULT_MARKET,
    stage: [...OPEN_STAGES],
    superseded_by: null,
  }
  const [, open] = await marketplace.listAndCountMarketplacePackages(filters, {
    select: ["id"],
    take: 1,
  })
  if (open === 0) {
    return 0
  }
  const round = Math.floor(context.at.getTime() / ROUND_MS)
  const skip = (round * OPEN_REFRESH_TAKE) % open
  const packages = await marketplace.listMarketplacePackages(filters, {
    select: ["id", "marketplace_order_id"],
    order: { created_at: "ASC", id: "ASC" },
    skip,
    take: OPEN_REFRESH_TAKE,
  })
  const orderIds = [...new Set(packages.map((pkg) => pkg.marketplace_order_id))]
  if (orderIds.length === 0) {
    return 0
  }
  const orders = await marketplace.listMarketplaceOrders(
    { id: orderIds },
    { select: ["id", "remote_order_number"] }
  )
  let refreshed = 0
  for (const order of orders) {
    if (Date.now() > deadline) {
      break
    }
    try {
      const found = await read({ market: DEFAULT_MARKET }, order.remote_order_number)
      if (found.length > 0) {
        await applyOrder(context, found)
        refreshed++
      }
    } catch (error) {
      result.failed++
      logger.warn({
        event: "marketplaces.order_refresh_failed",
        channel: context.channel,
        err: errorSummary(error),
      })
    }
  }
  return refreshed
}
