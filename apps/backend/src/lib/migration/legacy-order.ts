import { z } from "zod"
import { isHttpsUrl } from "../security/https-url"

/**
 * An old platform's order read whole (adr/0042 §4, the archive's long
 * form): its status on a fixed list, its amounts, and the `detail`
 * document a customer's and the shop's pages show. Source-neutral: every
 * source that reads whole orders writes this shape; one that does not
 * (Shopify, a file) leaves it out and its rows keep the short form.
 */

/** The fixed statuses an old order is shown with; the source's own word is kept beside it. */
export const LEGACY_ORDER_STATUSES = [
  "pending_payment",
  "processing",
  "on_hold",
  "completed",
  "cancelled",
  "refunded",
  "failed",
  "other",
] as const
export type LegacyOrderStatus = (typeof LEGACY_ORDER_STATUSES)[number]

/** The `detail` document's limits: a larger order is cut to them by `fitLegacyDetail`. */
export const LEGACY_DETAIL_CAPS = {
  text: 2000,
  lines: 500,
  notes: 50,
  /** Shipping, fee, coupon and tax lines, refunds and parcels, each. */
  other: 100,
} as const

const text = z.string().max(LEGACY_DETAIL_CAPS.text)
const maybe = text.nullable()
/** Lira as text, as the old shop showed it ("1299.90", a refund's "-50"). */
const amount = z.string().regex(/^-?\d{1,13}(\.\d{1,6})?$/)
const at = z.iso.datetime({ offset: true })
/** A link to the old platform: https only, never a script or another scheme. */
const link = z.string().refine(isHttpsUrl).nullable()
const list = <T extends z.ZodType>(item: T, max: number = LEGACY_DETAIL_CAPS.other) =>
  z.array(item).max(max)

const address = z.object({
  first_name: maybe,
  last_name: maybe,
  company: maybe,
  address_1: maybe,
  address_2: maybe,
  /** İlçe. */
  city: maybe,
  /** İl. */
  province: maybe,
  postal_code: maybe,
  country_code: maybe,
  phone: maybe,
  email: maybe,
})

const charge = z.object({ title: text, total: amount, tax: amount.nullable() })

export const legacyOrderDetailSchema = z.object({
  v: z.literal(1),
  billing: address.nullable(),
  shipping: address.nullable(),
  lines: list(
    z.object({
      title: text,
      /** The variant's options as the old shop wrote them ("Kırmızı / L"). */
      variant: maybe,
      sku: maybe,
      quantity: z.number().int().min(0).max(1_000_000),
      unit_price: amount.nullable(),
      subtotal: amount.nullable(),
      total: amount,
      tax: amount.nullable(),
    }),
    LEGACY_DETAIL_CAPS.lines
  ),
  shipping_lines: list(charge),
  fee_lines: list(charge),
  coupon_lines: list(z.object({ code: text, discount: amount })),
  tax_lines: list(
    z.object({ label: text, rate: z.number().min(0).max(100).nullable(), total: amount })
  ),
  refunds: list(z.object({ at: at.nullable(), total: amount, reason: maybe })),
  /** `customer`: the note went to the customer; false: the shop's own, shown in the panel only. */
  notes: list(
    z.object({ at: at.nullable(), text, customer: z.boolean() }),
    LEGACY_DETAIL_CAPS.notes
  ),
  tracking: list(z.object({ carrier: maybe, number: text, url: link, shipped_at: at.nullable() })),
  invoice: z.object({ number: maybe, url: link, at: at.nullable() }).nullable(),
})
export type LegacyOrderDetail = z.infer<typeof legacyOrderDetailSchema>

/** The long form's columns (`legacy_order`), from a source that reads whole orders. */
export interface LegacyOrderFull {
  status_code: LegacyOrderStatus
  /** The source's own status, a custom one too. */
  source_status: string
  subtotal: string | null
  discount_total: string | null
  shipping_total: string | null
  fee_total: string | null
  tax_total: string | null
  refunded_total: string | null
  prices_include_tax: boolean | null
  payment_method: string | null
  shipping_method: string | null
  customer_note: string | null
  paid_at: Date | null
  completed_at: Date | null
  /** When the source last changed it: a later run updates the row only from a newer one. */
  source_modified_at: Date | null
  detail: LegacyOrderDetail
}

/**
 * What a customer's copy of their data shows of an old order (KVKK,
 * adr/0041 §6): the short form and the long form's columns, staff notes
 * included (data about them); never the row's keys or erasure mark.
 */
export const LEGACY_ORDER_EXPORT_FIELDS = [
  "number",
  "placed_at",
  "currency_code",
  "total",
  "status",
  "email",
  "lines",
  "status_code",
  "source_status",
  "subtotal",
  "discount_total",
  "shipping_total",
  "fee_total",
  "tax_total",
  "refunded_total",
  "prices_include_tax",
  "payment_method",
  "shipping_method",
  "customer_note",
  "paid_at",
  "completed_at",
  "detail",
] as const

/** A kept old order's last source change, and whether its customer was erased here. */
export interface LegacyOrderStamp {
  source_modified_at: Date | null
  erased: boolean
}

/** What a run does with an old order. */
export type LegacyWrite = "add" | "update" | "keep"

const time = (value: Date | string | null | undefined): number | null =>
  value === null || value === undefined ? null : new Date(value).getTime()

/**
 * Not kept: added. Kept: updated only when the source changed it later
 * than the kept row says (a source without change times, Shopify or a
 * file, never updates: add-only, as before), never when its customer was
 * erased here (KVKK: their data does not come back).
 */
export function legacyWriteOf(
  kept: LegacyOrderStamp | undefined,
  incoming: { full?: Pick<LegacyOrderFull, "source_modified_at"> | null | undefined }
): LegacyWrite {
  if (!kept) {
    return "add"
  }
  const next = time(incoming.full?.source_modified_at)
  if (kept.erased || next === null) {
    return "keep"
  }
  const before = time(kept.source_modified_at)
  return before === null || next > before ? "update" : "keep"
}

const ARRAY_CAPS: Readonly<Record<string, number>> = {
  lines: LEGACY_DETAIL_CAPS.lines,
  notes: LEGACY_DETAIL_CAPS.notes,
}

const fitted = (value: unknown, key: string | null, cut: { any: boolean }): unknown => {
  if (typeof value === "string" && value.length > LEGACY_DETAIL_CAPS.text) {
    cut.any = true
    return value.slice(0, LEGACY_DETAIL_CAPS.text)
  }
  if (Array.isArray(value)) {
    const max = (key === null ? undefined : ARRAY_CAPS[key]) ?? LEGACY_DETAIL_CAPS.other
    cut.any ||= value.length > max
    return value.slice(0, max).map((item) => fitted(item, null, cut))
  }
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([name, item]) => [name, fitted(item, name, cut)])
    )
  }
  return value
}

/**
 * A detail cut to the caps (texts to 2,000 characters, 500 lines, 50
 * notes, 100 of every other list), then checked; `trimmed` says whether
 * anything was cut, for the run's report (nothing is dropped silently).
 * Throws on a shape the schema refuses.
 */
export function fitLegacyDetail(detail: LegacyOrderDetail): {
  detail: LegacyOrderDetail
  trimmed: boolean
} {
  const cut = { any: false }
  const result = legacyOrderDetailSchema.parse(fitted(detail, null, cut))
  return { detail: result, trimmed: cut.any }
}

/**
 * What an erased customer's order keeps of its detail (KVKK, adr/0041 §6):
 * the addresses, the notes and the parcels' tracking go; lines, amounts,
 * refunds and the invoice's number stay, as an order's do.
 */
export const erasedLegacyDetail = <T>(detail: T): T =>
  detail !== null && typeof detail === "object" && !Array.isArray(detail)
    ? { ...detail, billing: null, shipping: null, notes: [], tracking: [] }
    : detail
