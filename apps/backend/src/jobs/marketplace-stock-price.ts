import type { MedusaContainer } from "@medusajs/framework/types"
import { forEachOrderChannel } from "../workflows/marketplace/orders-run"
import { dueStockChannels, runStockPrice } from "../workflows/marketplace/stock-run"

/**
 * Every channel's stock and price (pazaryeri.md §7 `marketplace-stock-price`,
 * T-P4): looked at every minute, run when due (five minutes since the
 * last, or a minute after a stock or price changed here); each run reads
 * the channel's orders first, then sends what changed. A paused channel
 * sends nothing; "paused and zeroed" and a suspended plan send 0 once.
 */
export default async function marketplaceStockPrice(container: MedusaContainer) {
  const due = await dueStockChannels(container)
  if (due.size === 0) {
    return
  }
  await forEachOrderChannel(
    container,
    "stock",
    async (channel, adapter, standing) => {
      await runStockPrice(container, channel, adapter, standing)
    },
    due
  )
}

export const config = {
  name: "marketplace-stock-price",
  schedule: "* * * * *",
}
