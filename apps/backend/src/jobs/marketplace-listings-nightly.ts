import type { MedusaContainer } from "@medusajs/framework/types"
import { runListingSync } from "../workflows/marketplace/listings-sync"

/**
 * Every listing read nightly (pazaryeri.md §7 `marketplace-listings-
 * reconcile`): listings taken off sale or gone on the marketplace, hand
 * edits there, and its listings of our barcodes matched to our variants.
 */
export default async function marketplaceListingsNightly(container: MedusaContainer) {
  await runListingSync(container, "all")
}

export const config = {
  name: "marketplace-listings-nightly",
  // 03:40, the shop's quiet hours (the catalogue's weekly read is Monday 04:20)
  schedule: "40 3 * * *",
}
