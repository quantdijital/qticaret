import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { errorSummary, logger } from "../lib/logging"
import { markProductChanged } from "../workflows/marketplace/listings-changes"

/**
 * A product changed here marks its listings "değişiklik var"
 * (pazaryeri.md §5): content is never sent on its own, the shop sends it.
 * A product deleted pauses its listings (T-P4 sends their stock 0); the
 * rows stay for the orders that point at them. Never fails the save.
 */
export default async function marketplaceListingDirty({
  event,
  container,
}: SubscriberArgs<{ id?: string }>) {
  const id = event.data.id
  if (!id) {
    return
  }
  try {
    await markProductChanged(container, id, event.name === "product.deleted" ? "deleted" : "edited")
  } catch (error) {
    logger.warn({ event: "marketplaces.listing_dirty_failed", err: errorSummary(error) })
  }
}

export const config: SubscriberConfig = {
  event: ["product.updated", "catalog.product_saved", "media.saved", "product.deleted"],
}
