import { MARKETPLACE_ORDER_KEY } from "./order-plan"
import type { MarketplaceOrderMark } from "./order-plan"
import { MARKETPLACE_CHANNELS } from "./types"

/**
 * Which subscribers act on a marketplace's order (adr/0092 §9). The buyer
 * bought on the marketplace: no message, SMS, contract, consent,
 * conversion or fraud review of ours reaches them, and their purchase does
 * not feed our storefront's signals; the shop's own bookkeeping, alerts
 * and stock do run. Every subscriber of `order.placed` is listed here: a
 * test fails for one that is not (`subscriber-policy.unit.spec.ts`), so a
 * new subscriber's author decides.
 *
 * - `run`: acts as for any order;
 * - `skip`: returns at once for a marketplace order;
 * - `invoice_ours`: runs only where the channel's invoices are ours
 *   (`listing_settings.invoice_by = "ours"`, T-P7b), else skips.
 */
export type SubscriberPolicy = "run" | "skip" | "invoice_ours"

export const SUBSCRIBER_POLICY = {
  "staff-order-alerts": "run",
  "stock-short-alerts": "run",
  "order-exchange-rate": "run",
  "accounting-queue": "run",
  "tenant-webhooks-queue": "run",
  "einvoice-queue": "invoice_ours",
  "order-placed-message": "skip",
  conversions: "skip",
  "order-contracts": "skip",
  "checkout-consents": "skip",
  "fraud-review": "skip",
  "parcel-messages": "skip",
  "return-messages": "skip",
  "wholesale-order-stamp": "skip",
  "booking-orders": "skip",
  "gift-card-issue": "skip",
  "payment-link-paid": "skip",
  // Our storefront's "popular" is our shoppers' (entegrator-ozellikleri.md §7.4)
  "search-popularity": "skip",
  // Order, payment and parcel events besides `order.placed` (PR #644 review D1): our own invoice
  // only (none unless the channel's invoices are ours); no refund reaches the conversion APIs
  "einvoice-cancel": "run",
  "einvoice-return": "run",
  "refund-conversions": "skip",
  // T-P7a: tells the marketplace its package is prepared and handed over; acts on its orders only
  "marketplace-fulfillment": "run",
} as const satisfies Record<string, SubscriberPolicy>

export type PolicySubscriber = keyof typeof SUBSCRIBER_POLICY

/** The order's marketplace, from the mark the import writes; null for any other order. */
export function marketplaceMarkOf(
  metadata: Record<string, unknown> | null | undefined
): MarketplaceOrderMark | null {
  const mark = metadata?.[MARKETPLACE_ORDER_KEY]
  if (!mark || typeof mark !== "object") {
    return null
  }
  const channel = (mark as Record<string, unknown>)["channel"]
  return typeof channel === "string" &&
    (MARKETPLACE_CHANNELS as readonly string[]).includes(channel)
    ? (mark as MarketplaceOrderMark)
    : null
}
