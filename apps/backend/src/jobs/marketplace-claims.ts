import type { MedusaContainer } from "@medusajs/framework/types"
import { runClaims } from "../workflows/marketplace/claims-run"
import { forEachOrderChannel } from "../workflows/marketplace/orders-run"

/**
 * Every channel's claims, every five minutes (T-P8; pazaryeri.md §7): the
 * new and changed claims read, the shop's decisions sent, the approved
 * ones recorded on their orders, the 48-hour deadline told twelve hours
 * ahead. Runs while the channel is paused and in the plan's grace: a sold
 * order's return cannot wait (adr/0092 §7).
 */
export default async function marketplaceClaims(container: MedusaContainer) {
  await forEachOrderChannel(container, "claims", async (channel, adapter) => {
    await runClaims(container, channel, adapter)
  })
}

export const config = {
  name: "marketplace-claims",
  schedule: "*/5 * * * *",
}
