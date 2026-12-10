import { isHttpsUrl } from "../../security/https-url"
import { cleanText } from "../legacy-order"
import type { LegacyOrderDetail } from "../legacy-order"

/**
 * What an order's meta says that the archive keeps: tracking and the
 * invoice, ONLY from the well-known plugins named below (their keys and
 * shapes as each plugin documents them). The rest of the meta is never
 * stored (it may hold payment tokens, gateway answers, the buyer's
 * details). An order carrying a key that looks like tracking or an
 * invoice but is not in the table is counted, so the report tells the
 * owner what did not move.
 *
 * | Plugin                                         | Key                                   | Kept as   |
 * | ---------------------------------------------- | ------------------------------------- | --------- |
 * | WooCommerce Shipment Tracking (and AST, which  | `_wc_shipment_tracking_items`         | tracking  |
 * | writes the same key)                           |                                       |           |
 * | AfterShip Tracking                             | `_aftership_tracking_number`,         | tracking  |
 * |                                                | `_aftership_tracking_provider_name`   |           |
 * | PDF Invoices & Packing Slips (WP Overnight)    | `_wcpdf_invoice_number`,              | invoice   |
 * |                                                | `_wcpdf_invoice_date`                 |           |
 * | WooCommerce Subscriptions (renewal orders)     | `_subscription_renewal`               | counted   |
 */

export const KNOWN_META_KEYS: ReadonlySet<string> = new Set([
  "_wc_shipment_tracking_items",
  "_aftership_tracking_number",
  "_aftership_tracking_provider_name",
  "_wcpdf_invoice_number",
  "_wcpdf_invoice_date",
  "_wcpdf_invoice_date_formatted",
  "_wcpdf_invoice_number_data",
  "_wcpdf_invoice_settings",
])

// Keys that look like tracking or an invoice: counted when no plugin of the table wrote them
const LOOKS_KNOWN = /track|kargo|takip|shipment|cargo|invoice|fatura|e-?arsiv|efatura/i

export interface OrderMeta {
  tracking: LegacyOrderDetail["tracking"]
  invoice: LegacyOrderDetail["invoice"]
  /** It carries a tracking- or invoice-looking key no plugin of the table wrote. */
  unknown: boolean
  /** A WooCommerce Subscriptions renewal: its subscription itself does not move. */
  subscription: boolean
}

const short = (value: unknown, max = 200): string | null => {
  if (typeof value !== "string" && typeof value !== "number") {
    return null
  }
  const text = cleanText(String(value)).trim()
  return text === "" ? null : text.slice(0, max)
}

/** A Unix time (seconds) or a date text as ISO; null otherwise. */
const isoOf = (value: unknown): string | null => {
  const raw = short(value, 40)
  if (!raw) {
    return null
  }
  const date = /^\d{9,11}$/.test(raw) ? new Date(Number(raw) * 1000) : new Date(raw)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

const linkOf = (value: unknown): string | null => {
  const raw = short(value, 2000)
  return raw && isHttpsUrl(raw) ? raw : null
}

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

export function trackingOf(meta: readonly { key: string; value: unknown }[]): OrderMeta {
  const byKey = new Map(meta.map((entry) => [entry.key, entry.value]))
  const tracking: LegacyOrderDetail["tracking"] = []
  const items = byKey.get("_wc_shipment_tracking_items")
  for (const item of Array.isArray(items) ? items.slice(0, 100) : []) {
    const own = record(item)
    const number = short(own["tracking_number"])
    if (number) {
      tracking.push({
        carrier: short(own["custom_tracking_provider"]) ?? short(own["tracking_provider"]),
        number,
        url: linkOf(own["custom_tracking_link"]),
        shipped_at: isoOf(own["date_shipped"]),
      })
    }
  }
  const aftership = short(byKey.get("_aftership_tracking_number"))
  if (aftership) {
    tracking.push({
      carrier: short(byKey.get("_aftership_tracking_provider_name")),
      number: aftership,
      url: null,
      shipped_at: null,
    })
  }
  const invoiceNumber = short(byKey.get("_wcpdf_invoice_number"))
  const invoiceAt = isoOf(byKey.get("_wcpdf_invoice_date"))
  return {
    tracking,
    invoice:
      invoiceNumber || invoiceAt ? { number: invoiceNumber, url: null, at: invoiceAt } : null,
    unknown: meta.some((entry) => !KNOWN_META_KEYS.has(entry.key) && LOOKS_KNOWN.test(entry.key)),
    subscription: byKey.has("_subscription_renewal"),
  }
}
