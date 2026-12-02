import type { MedusaContainer } from "@medusajs/framework/types"
import { forEachOrderChannel } from "../workflows/marketplace/orders-run"
import { syncSettlementsLocked } from "../workflows/marketplace/settlements-sync"

/**
 * Every channel's settlement statement read once a day (entegrator-
 * ozellikleri.md §7.1, T-P9): since the last whole read, three days over
 * it. Three days without a success read as `sync_stalled` on the status
 * line. Runs while the channel is paused and through the plan's grace.
 */
export default async function marketplaceSettlements(container: MedusaContainer) {
  await forEachOrderChannel(container, "settlements", async (channel, adapter) => {
    await syncSettlementsLocked(container, channel, adapter)
  })
}

export const config = {
  name: "marketplace-settlements",
  // Every morning at 06:40, before the shop's day
  schedule: "40 6 * * *",
}
