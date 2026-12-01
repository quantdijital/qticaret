import type { MedusaContainer } from "@medusajs/framework/types"
import { runListingSync } from "../workflows/marketplace/listings-sync"

/**
 * The listings waiting for approval read every quarter hour (pazaryeri.md
 * §7 `marketplace-listings-reconcile`, review #5): approvals, rejections
 * and the batches whose four-hour result was missed.
 */
export default async function marketplaceListingsReconcile(container: MedusaContainer) {
  await runListingSync(container, "pending")
}

export const config = {
  name: "marketplace-listings-reconcile",
  schedule: "*/15 * * * *",
}
