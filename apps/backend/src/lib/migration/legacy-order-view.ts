import { z } from "zod"
import type {
  AdminLegacyOrder,
  AdminLegacyOrderSummary,
  LegacyOrderAddress,
  LegacyOrderLine,
  LegacyOrderStatusCode,
  StoreLegacyOrder,
  StoreLegacyOrderSummary,
} from "@qticaret/types/legacy-orders" with { "resolution-mode": "import" }
import { isHttpsUrl } from "../security/https-url"
import { LEGACY_ORDER_STATUSES, legacyOrderDetailSchema } from "./legacy-order"
import type { LegacyOrderDetail } from "./legacy-order"
import { erasedLegacyDetail } from "./legacy-order-rules"
import { amountText, canonicalAmount, currencyDigits } from "./legacy-amount"

/**
 * What the read routes answer of an old order (adr/0042 §4): built field by
 * field from an allow-list, never the row spread, so a column added later
 * stays out until named here. The store and the panel differ only by the
 * audience: the panel also gets the shop's own notes, the source and the
 * erasure mark. Never answered: the row's e-mail, its source key, its
 * customer id, `source_modified_at`, `erased_at`.
 */

export type LegacyOrderAudience = "store" | "admin"

/** The columns a list reads: no `detail` (up to 256 KB a row). */
export const LEGACY_ORDER_LIST_FIELDS = [
  "id",
  "source",
  "number",
  "placed_at",
  "currency_code",
  "total",
  "raw_total",
  "status",
  "status_code",
  "source_status",
  "lines",
  "erased_at",
] as const

/** The columns one order reads. */
export const LEGACY_ORDER_DETAIL_FIELDS = [
  ...LEGACY_ORDER_LIST_FIELDS,
  "subtotal",
  "raw_subtotal",
  "discount_total",
  "raw_discount_total",
  "shipping_total",
  "raw_shipping_total",
  "fee_total",
  "raw_fee_total",
  "tax_total",
  "raw_tax_total",
  "refunded_total",
  "raw_refunded_total",
  "prices_include_tax",
  "payment_method",
  "shipping_method",
  "customer_note",
  "paid_at",
  "completed_at",
  "detail",
] as const

// The answers' shapes live in @qticaret/types, where the panel and the storefront read them
export type {
  AdminLegacyOrderListResponse,
  AdminLegacyOrderResponse,
  StoreLegacyOrderListResponse,
  StoreLegacyOrderResponse,
} from "@qticaret/types/legacy-orders" with { "resolution-mode": "import" }

/** A row as the module lists it; anything may be missing or of another type. */
export type LegacyOrderRow = Record<string, unknown>

const textOrNull = (value: unknown): string | null => (typeof value === "string" ? value : null)

const isoOrNull = (value: unknown): string | null => {
  if (!(value instanceof Date) && typeof value !== "string") {
    return null
  }
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

const statusOf = (value: unknown): LegacyOrderStatusCode | null =>
  (LEGACY_ORDER_STATUSES as readonly unknown[]).includes(value)
    ? (value as LegacyOrderStatusCode)
    : null

const shortLine = z.object({
  title: z.string(),
  sku: z.string().nullable().catch(null),
  quantity: z.number().int().min(0),
  total: z.union([z.string(), z.number()]).transform(String),
})

/** The short form's lines (`lines: { lines: [...] }`); an unreadable entry is left out. */
export function shortLines(value: unknown, digits = 2): LegacyOrderLine[] {
  const list = (value as { lines?: unknown } | null | undefined)?.lines
  if (!Array.isArray(list)) {
    return []
  }
  return list.flatMap((entry) => {
    const line = shortLine.safeParse(entry)
    return line.success
      ? [
          {
            title: line.data.title,
            variant: null,
            sku: line.data.sku,
            quantity: line.data.quantity,
            unit_price: null,
            subtotal: null,
            total: canonicalAmount(line.data.total, digits),
            tax: null,
          },
        ]
      : []
  })
}

/** The long form's detail, or null for a short-form row (or one that does not read). */
export function detailOf(value: unknown): LegacyOrderDetail | null {
  if (value === null || value === undefined) {
    return null
  }
  const parsed = legacyOrderDetailSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}

const link = (value: string | null): string | null =>
  value !== null && isHttpsUrl(value) ? value : null

type DetailAddress = NonNullable<LegacyOrderDetail["billing"]>

/** An address field by field: one added to the schema later stays out until named here. */
const addressOf = (address: DetailAddress | null): LegacyOrderAddress | null =>
  address === null
    ? null
    : {
        first_name: address.first_name,
        last_name: address.last_name,
        company: address.company,
        address_1: address.address_1,
        address_2: address.address_2,
        city: address.city,
        province: address.province,
        postal_code: address.postal_code,
        country_code: address.country_code,
        phone: address.phone,
        email: address.email,
      }

/** Amounts in one form (`canonicalAmount`), in the order's currency's decimals. */
interface Money {
  (value: string): string
  (value: string | null): string | null
}
const moneyIn = (digits: number): Money =>
  ((value: string | null) => (value === null ? null : canonicalAmount(value, digits))) as Money

const lineOf =
  (money: Money) =>
  (line: LegacyOrderDetail["lines"][number]): LegacyOrderLine => ({
    title: line.title,
    variant: line.variant,
    sku: line.sku,
    quantity: line.quantity,
    unit_price: money(line.unit_price),
    subtotal: money(line.subtotal),
    total: money(line.total),
    tax: money(line.tax),
  })

const isErased = (row: LegacyOrderRow) =>
  row["erased_at"] !== null && row["erased_at"] !== undefined

function summaryOf(row: LegacyOrderRow, full: boolean): StoreLegacyOrderSummary {
  const lines = shortLines(row["lines"])
  const digits = currencyDigits(row["currency_code"])
  return {
    id: String(row["id"]),
    number: String(row["number"]),
    placed_at: isoOrNull(row["placed_at"]) ?? "",
    form: full ? "full" : "short",
    status_code: statusOf(row["status_code"]),
    source_status: textOrNull(row["source_status"]) ?? textOrNull(row["status"]),
    currency_code: String(row["currency_code"]),
    total: amountText(row, "total", digits) ?? canonicalAmount("0", digits),
    item_count: lines.reduce((sum, line) => sum + line.quantity, 0),
  }
}

const marks = (row: LegacyOrderRow) => ({ source: String(row["source"]), erased: isErased(row) })

/**
 * A list row. The list does not read the detail: a row is in the long form
 * when it has a fixed status (`status_code` is written with the detail, both
 * or neither; `legacyOrderFullSchema`).
 */
export function legacyOrderSummary(row: LegacyOrderRow, audience: "store"): StoreLegacyOrderSummary
export function legacyOrderSummary(row: LegacyOrderRow, audience: "admin"): AdminLegacyOrderSummary
export function legacyOrderSummary(
  row: LegacyOrderRow,
  audience: LegacyOrderAudience
): StoreLegacyOrderSummary | AdminLegacyOrderSummary {
  const summary = summaryOf(row, statusOf(row["status_code"]) !== null)
  return audience === "admin" ? { ...summary, ...marks(row) } : summary
}

/** One order whole: the store's notes are the ones sent to the customer only. */
export function legacyOrderView(row: LegacyOrderRow, audience: "store"): StoreLegacyOrder
export function legacyOrderView(row: LegacyOrderRow, audience: "admin"): AdminLegacyOrder
export function legacyOrderView(
  row: LegacyOrderRow,
  audience: LegacyOrderAudience
): StoreLegacyOrder | AdminLegacyOrder {
  const erased = isErased(row)
  // An erased customer's order is shown erased whatever is stored (KVKK): never trust the write
  const detail = erased ? erasedLegacyDetail(row["detail"]) : detailOf(row["detail"])
  const head = summaryOf(row, detail !== null)
  const digits = currencyDigits(row["currency_code"])
  const money = moneyIn(digits)
  const amount = (column: string) => amountText(row, column, digits)
  const charge = ({ title, total, tax }: { title: string; total: string; tax: string | null }) => ({
    title,
    total: money(total),
    tax: money(tax),
  })
  const view: StoreLegacyOrder = {
    id: head.id,
    number: head.number,
    placed_at: head.placed_at,
    form: head.form,
    status_code: head.status_code,
    source_status: head.source_status,
    currency_code: head.currency_code,
    totals: {
      total: head.total,
      subtotal: amount("subtotal"),
      discount_total: amount("discount_total"),
      shipping_total: amount("shipping_total"),
      fee_total: amount("fee_total"),
      tax_total: amount("tax_total"),
      refunded_total: amount("refunded_total"),
      prices_include_tax:
        typeof row["prices_include_tax"] === "boolean" ? row["prices_include_tax"] : null,
    },
    payment_method: textOrNull(row["payment_method"]),
    shipping_method: textOrNull(row["shipping_method"]),
    customer_note: erased ? null : textOrNull(row["customer_note"]),
    paid_at: isoOrNull(row["paid_at"]),
    completed_at: isoOrNull(row["completed_at"]),
    billing: addressOf(detail?.billing ?? null),
    shipping: addressOf(detail?.shipping ?? null),
    lines: detail ? detail.lines.map(lineOf(money)) : shortLines(row["lines"], digits),
    shipping_lines: (detail?.shipping_lines ?? []).map(charge),
    fee_lines: (detail?.fee_lines ?? []).map(charge),
    coupon_lines: (detail?.coupon_lines ?? []).map(({ code, discount }) => ({
      code,
      discount: money(discount),
    })),
    tax_lines: (detail?.tax_lines ?? []).map(({ label, rate, total }) => ({
      label,
      rate,
      total: money(total),
    })),
    refunds: (detail?.refunds ?? []).map(({ at, total, reason }) => ({
      at,
      total: money(total),
      reason,
    })),
    tracking: (detail?.tracking ?? []).map(({ carrier, number, url, shipped_at }) => ({
      carrier,
      number,
      url: link(url),
      shipped_at,
    })),
    invoice: detail?.invoice
      ? { number: detail.invoice.number, url: link(detail.invoice.url), at: detail.invoice.at }
      : null,
    notes: (detail?.notes ?? [])
      .filter((note) => audience === "admin" || note.customer)
      .map(({ at, text, customer }) => ({ at, text, customer })),
  }
  return audience === "admin" ? { ...view, ...marks(row) } : view
}
