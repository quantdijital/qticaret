import type { MedusaContainer } from "@medusajs/framework/types"
import { runListingSync } from "../workflows/marketplace/listings-sync"

/**
 * The listing batches' results while the marketplace keeps them (Trendyol
 * four hours; pazaryeri.md §7 `marketplace-batches`): approval waits,
 * rejections told with the marketplace's reasons.
 */
export default async function marketplaceListingBatches(container: MedusaContainer) {
  await runListingSync(container, "batches")
}

export const config = {
  name: "marketplace-listing-batches",
  schedule: "*/2 * * * *",
}
