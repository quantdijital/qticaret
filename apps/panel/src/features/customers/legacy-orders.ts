import type { TFunction } from "i18next"
import type {
  AdminLegacyOrderSummary,
  LegacyOrderAddress,
  LegacyOrderNote,
  LegacyOrderStatusCode,
  LegacyOrderTotals,
} from "@qticaret/types"
import type { StatusTone } from "@qticaret/admin-ui/patterns/status-badge"
import { formatDate } from "@qticaret/admin-ui/lib/format"

export const L = "customers.legacy"

export const LEGACY_STATUS_TONE: Record<LegacyOrderStatusCode, StatusTone> = {
  pending_payment: "warning",
  processing: "info",
  on_hold: "warning",
  completed: "success",
  cancelled: "neutral",
  refunded: "neutral",
  failed: "danger",
  other: "neutral",
}

type StatusOf = Pick<AdminLegacyOrderSummary, "status_code" | "source_status">

/**
 * The status shown: the fixed one in Turkish; a short-form order (Shopify,
 * a file) has none, so its old platform's own word, as it was written.
 */
export function legacyStatusLabel(t: TFunction, order: StatusOf): string {
  if (order.status_code) {
    return t(`${L}.status.${order.status_code}`)
  }
  return order.source_status ?? t(`${L}.status.other`)
}

export function legacyStatusTone(order: StatusOf): StatusTone {
  return order.status_code ? LEGACY_STATUS_TONE[order.status_code] : "neutral"
}

/** "woocommerce" → WooCommerce; a file's ("bundle:my-shop") → "Dosya"; an unknown one as it is. */
export function legacySourceLabel(t: TFunction, source: string): string {
  const [kind = source] = source.split(":")
  return t(`${L}.source.${kind}`, { defaultValue: kind })
}

/** The notes the customer was sent, and the shop's own (never shown to the customer). */
export function splitNotes(notes: LegacyOrderNote[]): {
  customer: LegacyOrderNote[]
  staff: LegacyOrderNote[]
} {
  return {
    customer: notes.filter((note) => note.customer),
    staff: notes.filter((note) => !note.customer),
  }
}

export type TotalKey =
  "subtotal" | "discount_total" | "shipping_total" | "fee_total" | "tax_total" | "refunded_total"

const TOTAL_KEYS: TotalKey[] = [
  "subtotal",
  "discount_total",
  "shipping_total",
  "fee_total",
  "tax_total",
  "refunded_total",
]

// A zero discount, fee or refund says nothing; a zero shipping (free) or tax does
const HIDDEN_WHEN_ZERO = new Set<TotalKey>(["discount_total", "fee_total", "refunded_total"])

/** The breakdown above the total: what the old platform kept, zeros that say nothing left out. */
export function totalRows(totals: LegacyOrderTotals): { key: TotalKey; amount: string }[] {
  return TOTAL_KEYS.flatMap((key) => {
    const amount = totals[key]
    if (amount === null || (HIDDEN_WHEN_ZERO.has(key) && Number(amount) === 0)) {
      return []
    }
    return [{ key, amount }]
  })
}

/** A date the old platform may not have kept. */
export function dateOrNull(value: string | null): string | null {
  return value ? formatDate(value) : null
}

/** An address as lines to print; empty when nothing of it is left. */
export function addressLines(address: LegacyOrderAddress | null): string[] {
  if (!address) {
    return []
  }
  const join = (parts: (string | null)[], by: string) =>
    parts.filter((part): part is string => Boolean(part?.trim())).join(by)
  return [
    join([address.first_name, address.last_name], " "),
    address.company ?? "",
    join([address.address_1, address.address_2], " "),
    join([address.postal_code, join([address.city, address.province], " / ")], " "),
    address.country_code ? address.country_code.toUpperCase() : "",
    address.phone ?? "",
    address.email ?? "",
  ].filter((line) => line.trim() !== "")
}
