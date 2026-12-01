import type { MedusaContainer } from "@medusajs/framework/types"
import { pollOrdersLocked } from "../workflows/marketplace/orders-poll"
import { forEachOrderChannel } from "../workflows/marketplace/orders-run"

/**
 * Every channel's changed orders read every five minutes (pazaryeri.md §7
 * `marketplace-orders-poll`, T-P5): Trendyol by its last change, N11 by
 * its read half. Runs while the channel is paused, and thirty days after
 * its plan stopped (adr/0092 §7); one run a channel at a time (its orders key).
 */
export default async function marketplaceOrdersPoll(container: MedusaContainer) {
  await forEachOrderChannel(container, "orders", async (channel, adapter) => {
    await pollOrdersLocked(container, channel, adapter)
  })
}

export const config = {
  name: "marketplace-orders-poll",
  schedule: "*/5 * * * *",
}
