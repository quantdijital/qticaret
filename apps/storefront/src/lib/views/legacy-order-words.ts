import { formatMoney } from "@qticaret/ui"
import type {
  LegacyOrderAddressView,
  LegacyOrderPageView,
  LegacyOrderParcelView,
  Translate,
} from "@qticaret/ui"
import type {
  LegacyOrderAddress,
  LegacyOrderStatusCode,
  StoreLegacyOrder,
} from "@qticaret/types/legacy-orders"
import { DATE } from "./account-shared"
import { routeTo } from "@qticaret/ui/routes"
import { dateFormat, intlTag, localeOf } from "@qticaret/ui/lib/locale"

// An old order (adr/0042 §4) in the customer's words: pure, the fetching is account-legacy-orders.ts

/**
 * Its status in words: the fixed code's label; the old site's own word for
 * a short-form order (no code) and for "other" (the label would say less).
 */
export function legacyStatus(
  t: Translate,
  code: LegacyOrderStatusCode | null,
  source: string | null
): string | null {
  const own = source?.trim() ? source.trim() : null
  if (code === null || (code === "other" && own !== null)) {
    return own
  }
  return t(`legacy_order.status_${code}`)
}

/** An exact lira text ("2599.80") in the page's language and the order's currency. */
export const legacyMoney = (t: Translate, amount: string, currency: string): string =>
  formatMoney(amount, localeOf(t), currency.toUpperCase())

/** A date in the account's form; null for none or one that does not read. */
export function legacyDate(t: Translate, iso: string | null): string | null {
  if (!iso) {
    return null
  }
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? null : dateFormat(localeOf(t), DATE).format(date)
}

/** A link the page may show: https only, else none (the server checked it too). */
export function safeLink(url: string | null): string | null {
  if (!url) {
    return null
  }
  try {
    return new URL(url).protocol === "https:" ? url : null
  } catch {
    return null
  }
}

const isZero = (amount: string | null): boolean => amount === null || Number(amount) === 0
const unsigned = (amount: string): string => amount.replace(/^-/, "")
const present = (value: string | null | undefined): value is string =>
  typeof value === "string" && value.trim() !== ""

function countryName(t: Translate, code: string | null): string | null {
  if (!present(code) || code.toUpperCase() === "TR") {
    return null
  }
  const upper = code.toUpperCase()
  try {
    return new Intl.DisplayNames([intlTag(localeOf(t))], { type: "region" }).of(upper) ?? upper
  } catch {
    return code.toUpperCase()
  }
}

/** An address in lines; none when it holds nothing to show. */
export function legacyAddress(
  t: Translate,
  address: LegacyOrderAddress | null
): LegacyOrderAddressView | null {
  if (!address) {
    return null
  }
  const name = [address.first_name, address.last_name].filter(present).join(" ")
  const place = [[address.city, address.province].filter(present).join(" / "), address.postal_code]
    .filter(present)
    .join(" ")
  const lines = [
    address.company,
    address.address_1,
    address.address_2,
    place,
    countryName(t, address.country_code),
    address.phone,
  ].filter(present)
  return name === "" && lines.length === 0 ? null : { name, lines }
}

/** The breakdown before the total: what the old site kept, a zero discount or fee left out. */
function amountsOf(t: Translate, order: StoreLegacyOrder): LegacyOrderPageView["amounts"] {
  const money = (amount: string) => legacyMoney(t, amount, order.currency_code)
  const { totals } = order
  const amounts: LegacyOrderPageView["amounts"] = []
  if (totals.subtotal !== null) {
    amounts.push({ label: t("legacy_order.subtotal"), value: money(totals.subtotal) })
  }
  if (totals.discount_total !== null && !isZero(totals.discount_total)) {
    const codes = order.coupon_lines.map((coupon) => coupon.code).filter(present)
    amounts.push({
      label:
        codes.length > 0
          ? t("legacy_order.discount_codes", { codes: codes.join(", ") })
          : t("legacy_order.discount"),
      value: money(unsigned(totals.discount_total)),
      discount: true,
    })
  }
  if (totals.shipping_total !== null) {
    amounts.push({ label: t("legacy_order.shipping"), value: money(totals.shipping_total) })
  }
  if (totals.fee_total !== null && !isZero(totals.fee_total)) {
    amounts.push({ label: t("legacy_order.fees"), value: money(totals.fee_total) })
  }
  if (totals.tax_total !== null && !isZero(totals.tax_total)) {
    amounts.push({
      label: t(totals.prices_include_tax ? "legacy_order.tax_included" : "legacy_order.tax"),
      value: money(totals.tax_total),
    })
  }
  return amounts
}

function factsOf(t: Translate, order: StoreLegacyOrder): LegacyOrderPageView["facts"] {
  const facts: [string, string | null][] = [
    ["legacy_order.payment_method", order.payment_method],
    ["legacy_order.shipping_method", order.shipping_method],
    ["legacy_order.paid_at", legacyDate(t, order.paid_at)],
    ["legacy_order.completed_at", legacyDate(t, order.completed_at)],
  ]
  return facts.flatMap(([key, value]) => (present(value) ? [{ label: t(key), value }] : []))
}

/** One old order, whole, in words; the short form shows what it has. */
export function legacyOrderPageView(t: Translate, order: StoreLegacyOrder): LegacyOrderPageView {
  const money = (amount: string) => legacyMoney(t, amount, order.currency_code)
  const invoice = order.invoice
  const invoiceView =
    invoice && (present(invoice.number) || safeLink(invoice.url) !== null)
      ? {
          number: present(invoice.number) ? invoice.number : null,
          at: legacyDate(t, invoice.at),
          url: safeLink(invoice.url),
        }
      : null
  return {
    number: order.number,
    placedAt: legacyDate(t, order.placed_at) ?? "",
    status: legacyStatus(t, order.status_code, order.source_status),
    backPath: routeTo("accountOrders", localeOf(t)),
    lines: order.lines.map((line) => ({
      title: line.title,
      variant: present(line.variant) ? line.variant : null,
      quantity: line.quantity,
      unitPrice: line.unit_price === null ? null : money(line.unit_price),
      total: money(line.total),
    })),
    amounts: amountsOf(t, order),
    total: money(order.totals.total),
    refunded:
      order.totals.refunded_total === null || isZero(order.totals.refunded_total)
        ? null
        : money(unsigned(order.totals.refunded_total)),
    facts: factsOf(t, order),
    billing: legacyAddress(t, order.billing),
    shipping: legacyAddress(t, order.shipping),
    parcels: order.tracking.map((parcel): LegacyOrderParcelView => ({
      carrier: present(parcel.carrier) ? parcel.carrier : null,
      number: parcel.number,
      url: safeLink(parcel.url),
      shippedAt: legacyDate(t, parcel.shipped_at),
    })),
    invoice: invoiceView,
    refunds: order.refunds.map((refund) => ({
      at: legacyDate(t, refund.at),
      total: money(unsigned(refund.total)),
      reason: present(refund.reason) ? refund.reason : null,
    })),
    notes: order.notes
      .filter((note) => note.customer && present(note.text))
      .map((note) => ({ at: legacyDate(t, note.at), text: note.text })),
    customerNote: present(order.customer_note) ? order.customer_note : null,
  }
}
