import { cleanText } from "../legacy-order"
import type { LegacyOrderDetail, LegacyOrderStatus } from "../legacy-order"
import { checkedLegacyFull, fitLegacyDetail } from "../legacy-order-rules"
import type { SourceOrder } from "../types"
import { trackingOf } from "./order-meta"
import type { OrderMeta } from "./order-meta"
import { provinceOf } from "./people"
import { amountOf, gmtDate, sumAmounts, unsigned } from "./records"
import type { WooAddress, WooLineItem, WooNote, WooOrder, WooRefund } from "./records"

/**
 * A WooCommerce order as an old order of the archive (adr/0042 §4), whole:
 * its status on the fixed list (the site's own word kept), amounts as the
 * site wrote them (exact text), addresses, lines, charges, refunds, notes
 * and, from a few well-known plugins only, tracking and the invoice. The
 * buyer's IP address, browser, the order key, payment tokens and the raw
 * meta are never read (records.ts strips them).
 */

const STATUSES: Readonly<Record<string, LegacyOrderStatus>> = {
  pending: "pending_payment",
  processing: "processing",
  "on-hold": "on_hold",
  completed: "completed",
  cancelled: "cancelled",
  refunded: "refunded",
  failed: "failed",
}

// The short form's status, as the customer's page names it (Turkish, as the other sources')
const LABELS: Readonly<Record<LegacyOrderStatus, string>> = {
  pending_payment: "Ödeme bekleniyor",
  processing: "Hazırlanıyor",
  on_hold: "Beklemede",
  completed: "Tamamlandı",
  cancelled: "İptal edildi",
  refunded: "İade edildi",
  failed: "Başarısız",
  other: "Diğer",
}

/** WooCommerce's status on the fixed list; a custom one (a plugin's) is `other`. */
export const statusCodeOf = (status: string): LegacyOrderStatus =>
  STATUSES[status.trim().toLowerCase().replace(/^wc-/, "")] ?? "other"

const text = (value: string | null | undefined): string | null => {
  const clean = cleanText(value ?? "").trim()
  return clean === "" ? null : clean
}

// A note or a reason may carry the site's HTML (links, line breaks): kept as plain text
const plain = (value: string | null | undefined): string | null =>
  text(
    (value ?? "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]*>/g, "")
      .replace(/&amp;/g, "&")
      .replace(/&nbsp;/g, " ")
  )

const iso = (value: string | null | undefined): string | null =>
  gmtDate(value)?.toISOString() ?? null

const detailAddress = (address: WooAddress | null | undefined): LegacyOrderDetail["billing"] =>
  address && Object.values(address).some((part) => (part ?? "").trim() !== "")
    ? {
        first_name: text(address.first_name),
        last_name: text(address.last_name),
        company: text(address.company),
        address_1: text(address.address_1),
        address_2: text(address.address_2),
        city: text(address.city),
        province: provinceOf(address.state),
        postal_code: text(address.postcode),
        country_code: text(address.country)?.toLowerCase() ?? null,
        phone: text(address.phone),
        email: text(address.email),
      }
    : null

/** A line's options as the shop showed them ("Renk: Siyah / Boy: M"); hidden meta is never shown. */
function variantOf(line: WooLineItem): string | null {
  const parts = line.meta_data
    .filter((meta) => !meta.key.startsWith("_"))
    .flatMap((meta) => {
      const shown = meta.display_value ?? meta.value
      const value =
        typeof shown === "string" || typeof shown === "number" ? plain(String(shown)) : null
      return value ? [`${plain(meta.display_key ?? meta.key) ?? meta.key}: ${value}`] : []
    })
  return parts.length > 0 ? parts.join(" / ") : null
}

/** Thrown for an amount that is no amount: the order is refused, its siblings move. */
class BadAmount extends Error {}

const must = (value: string | number | null | undefined): string => {
  const amount = amountOf(value)
  if (amount === null) {
    throw new BadAmount()
  }
  return amount
}
const maybe = (value: string | number | null | undefined): string | null =>
  value === null || value === undefined || value === "" ? null : must(value)

export type MappedOrder =
  | { order: SourceOrder; meta: OrderMeta; refused?: undefined }
  | { order?: undefined; meta?: undefined; refused: "migration.order_invalid" }

/**
 * The order with its detail, refunds and notes as the run read them (none
 * when it read none); fitted to the archive's caps. A shape the archive
 * refuses, or an amount that is none, refuses the order alone.
 */
export function orderOf(
  raw: WooOrder,
  extra: { refunds?: readonly WooRefund[]; notes?: readonly WooNote[] } = {}
): MappedOrder & { trimmed?: boolean } {
  try {
    return mapOrder(raw, extra)
  } catch (error) {
    if (error instanceof BadAmount || (error as { name?: string }).name === "ZodError") {
      return { refused: "migration.order_invalid" }
    }
    throw error
  }
}

function mapOrder(
  raw: WooOrder,
  extra: { refunds?: readonly WooRefund[]; notes?: readonly WooNote[] }
): MappedOrder & { trimmed: boolean } {
  const placed = gmtDate(raw.date_created_gmt)
  const currency = raw.currency.trim().toLowerCase()
  if (!placed || !/^[a-z]{3}$/.test(currency)) {
    return { refused: "migration.order_invalid", trimmed: false }
  }
  const code = statusCodeOf(raw.status)
  const lines = raw.line_items.map((line) => ({
    title: text(line.name) ?? "",
    variant: variantOf(line),
    sku: text(line.sku),
    quantity: line.quantity,
    unit_price: maybe(line.price),
    subtotal: maybe(line.subtotal),
    total: must(line.total ?? "0"),
    tax: maybe(line.total_tax),
  }))
  const charge = (title: string | null | undefined, total: unknown, tax: unknown) => ({
    title: text(title) ?? "",
    total: must((total ?? "0") as string),
    tax: maybe(tax as string | null | undefined),
  })
  const shipping = raw.shipping_lines.map((line) =>
    charge(line.method_title, line.total, line.total_tax)
  )
  const fees = raw.fee_lines.map((line) => charge(line.name, line.total, line.total_tax))
  // Refunds read whole (their dates) when the run fetched them; else the order's own list
  const refunds = extra.refunds
    ? extra.refunds.map((refund) => ({
        at: iso(refund.date_created_gmt),
        total: unsigned(must(refund.amount ?? "0")),
        reason: plain(refund.reason),
      }))
    : raw.refunds.map((refund) => ({
        at: null,
        total: unsigned(must(refund.total ?? "0")),
        reason: plain(refund.reason),
      }))
  const meta = trackingOf(raw.meta_data)
  const detail: LegacyOrderDetail = {
    v: 1,
    billing: detailAddress(raw.billing),
    shipping: detailAddress(raw.shipping),
    lines,
    shipping_lines: shipping,
    fee_lines: fees,
    coupon_lines: raw.coupon_lines.map((line) => ({
      code: text(line.code),
      discount: must(line.discount ?? "0"),
    })),
    tax_lines: raw.tax_lines.map((line) => ({
      label: text(line.label) ?? "",
      rate: line.rate_percent ?? null,
      total: sumAmounts([must(line.tax_total ?? "0"), must(line.shipping_tax_total ?? "0")]),
    })),
    refunds,
    notes: [...(extra.notes ?? [])]
      .sort((a, b) => (a.date_created_gmt ?? "").localeCompare(b.date_created_gmt ?? ""))
      .flatMap((note) => {
        const body = plain(note.note)
        return body
          ? [{ at: iso(note.date_created_gmt), text: body, customer: note.customer_note }]
          : []
      }),
    tracking: meta.tracking,
    invoice: meta.invoice,
  }
  const fitted = fitLegacyDetail(detail)
  const subtotal = sumAmounts(lines.map((line) => line.subtotal ?? line.total))
  const checked = checkedLegacyFull({
    status_code: code,
    source_status: text(raw.status) ?? raw.status,
    subtotal: lines.length > 0 ? subtotal : null,
    discount_total: maybe(raw.discount_total),
    shipping_total: maybe(raw.shipping_total),
    fee_total: fees.length > 0 ? sumAmounts(fees.map((fee) => fee.total)) : null,
    tax_total: maybe(raw.total_tax),
    refunded_total: refunds.length > 0 ? sumAmounts(refunds.map((refund) => refund.total)) : null,
    prices_include_tax: raw.prices_include_tax ?? null,
    payment_method: text(raw.payment_method_title)?.slice(0, 200) ?? null,
    shipping_method: text(shipping[0]?.title)?.slice(0, 200) ?? null,
    customer_note: plain(raw.customer_note)?.slice(0, 2000) ?? null,
    paid_at: gmtDate(raw.date_paid_gmt),
    completed_at: gmtDate(raw.date_completed_gmt),
    source_modified_at: gmtDate(raw.date_modified_gmt),
    detail: fitted.detail,
  })
  if (!checked.full) {
    return { refused: "migration.order_invalid", trimmed: fitted.trimmed }
  }
  const email = text(raw.billing?.email)
  return {
    order: {
      source_key: String(raw.id),
      number: text(raw.number)?.slice(0, 64) ?? String(raw.id),
      created_at: placed,
      currency,
      total: must(raw.total ?? "0"),
      status: code === "other" ? (text(raw.status)?.slice(0, 200) ?? LABELS.other) : LABELS[code],
      customer_email: email,
      ...(raw.customer_id > 0 ? { customer_source_key: String(raw.customer_id) } : {}),
      lines: checked.full.detail.lines.map((line) => ({
        title: line.title,
        sku: line.sku,
        quantity: line.quantity,
        total: line.total,
      })),
      full: checked.full,
    },
    meta,
    trimmed: fitted.trimmed,
  }
}
