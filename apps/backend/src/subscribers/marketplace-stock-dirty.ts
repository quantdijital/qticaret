import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { PricingEvents } from "@medusajs/framework/utils"
import { errorSummary, logger } from "../lib/logging"
import { markStockDirty } from "../workflows/marketplace/stock-dirty"

/**
 * A stock or price changed here brings the marketplaces' next stock-price
 * run early (pazaryeri.md §7, T-P4): the channels are marked, the job sends
 * a minute later (many changes, one run). What changed is not passed on:
 * the run reads every listing's numbers again and sends the changed lines.
 * Never fails what changed.
 */
export default async function marketplaceStockDirty({ container }: SubscriberArgs) {
  try {
    await markStockDirty(container)
  } catch (error) {
    logger.warn({ event: "marketplaces.stock_dirty_failed", err: errorSummary(error) })
  }
}

export const config: SubscriberConfig = {
  event: [
    "inventory-level.created",
    "inventory-level.updated",
    "inventory-level.deleted",
    "reservation-item.created",
    "reservation-item.updated",
    "reservation-item.deleted",
    PricingEvents.PRICE_CREATED,
    PricingEvents.PRICE_UPDATED,
    PricingEvents.PRICE_DELETED,
    PricingEvents.PRICE_LIST_CREATED,
    PricingEvents.PRICE_LIST_UPDATED,
    PricingEvents.PRICE_LIST_DELETED,
  ],
}
