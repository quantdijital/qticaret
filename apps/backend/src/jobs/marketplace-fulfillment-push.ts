import type { MedusaContainer } from "@medusajs/framework/types"
import { pushChannelPackages } from "../workflows/marketplace/fulfillment-run"
import { forEachOrderChannel } from "../workflows/marketplace/orders-run"
import { sendSellerCancels } from "../workflows/marketplace/seller-cancel"

/**
 * Every channel's waiting package steps and labels, every two minutes
 * (T-P7a; pazaryeri.md §7): Picking, Invoiced, the own carrier's tracking
 * number, the agreed carrier's label. Runs while the channel is paused and
 * thirty days after its plan stopped (adr/0092 §7); a subscriber already
 * tried right after the shop acted, this is what did not pass then.
 */
export default async function marketplaceFulfillmentPush(container: MedusaContainer) {
  await forEachOrderChannel(container, "fulfillment", async (channel, adapter) => {
    // T-P8: the shop's cancels ("tedarik edilemedi") first, then their orders read again:
    // a package's waiting Invoiced must not reach the marketplace before its cancel
    await sendSellerCancels(container, channel, adapter)
    await pushChannelPackages(container, channel, adapter)
  })
}

export const config = {
  name: "marketplace-fulfillment-push",
  schedule: "*/2 * * * *",
}
