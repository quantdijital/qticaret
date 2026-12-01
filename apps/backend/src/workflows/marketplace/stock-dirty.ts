import type { MedusaContainer } from "@medusajs/framework/types"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import { marketplaceOf } from "./listings-context"

type Container = Pick<MedusaContainer, "resolve">

/**
 * A stock or price changed here (T-P4): the connected channels' next
 * stock-price run comes early (`stockRunDue`, debounced a minute). A
 * channel already marked keeps its first mark, so a stream of changes
 * cannot keep pushing the run away.
 */
export async function markStockDirty(container: Container, at: Date = new Date()): Promise<void> {
  const marketplace = marketplaceOf(container)
  const rows = await marketplace.listMarketplaceChannels(
    { market: DEFAULT_MARKET, bound_instance: { $ne: null }, stock_dirty_at: null },
    { select: ["id"] }
  )
  if (rows.length > 0) {
    await marketplace.updateMarketplaceChannels(
      rows.map((row) => ({ id: row.id, stock_dirty_at: at }))
    )
  }
}
