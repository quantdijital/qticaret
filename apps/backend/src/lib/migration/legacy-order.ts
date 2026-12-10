import { z } from "zod"
import { isHttpsUrl } from "../security/https-url"

/**
 * An old platform's order read whole (adr/0042 §4, the archive's long
 * form): its status on a fixed list, its amounts, and the `detail`
 * document a customer's and the shop's pages show. Source-neutral: every
 * source that reads whole orders writes this shape; one that does not
 * (Shopify, a file) leaves it out and its rows keep the short form.
 * The rules over it (fit, check, erase, export) are in `legacy-order-rules.ts`.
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

/** The long form's limits: a larger detail is cut to them by `fitLegacyDetail`. */
export const LEGACY_DETAIL_CAPS = {
  text: 2000,
  lines: 500,
  notes: 50,
  /** Shipping, fee, coupon and tax lines, refunds and parcels, each. */
  other: 100,
  /** A status's or a method's title. */
  label: 200,
  /** The whole `detail` document, serialised (UTF-8 bytes). */
  bytes: 256 * 1024,
} as const

// C0/C1 controls (tab and line breaks kept) and the bidi marks that can turn text around
// eslint-disable-next-line no-control-regex
const UNSAFE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F‎‏‪-‮⁦-⁩]/g

/** Free text as it may be stored: no control characters, no bidi overrides. */
export const cleanText = (value: string): string => value.replace(UNSAFE, "")

const textOf = (max: number) => z.string().transform(cleanText).pipe(z.string().max(max))
const text = textOf(LEGACY_DETAIL_CAPS.text)
const maybe = text.nullable()
/** Lira as text, as the old shop showed it ("1299.90", a refund's "-50"); exact in a bigNumber. */
export const LEGACY_AMOUNT = /^-?\d{1,13}(\.\d{1,6})?$/
const amount = z.string().regex(LEGACY_AMOUNT)
const at = z.iso.datetime({ offset: true })
/**
 * A link to the old platform: https only, never a script or another
 * scheme. Never fetched by the server; a page that shows it opens it with
 * `rel="noopener noreferrer"` (storefront and panel, PR 6/7).
 */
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
      /** The variant's options as the old shop wrote them ("Kırmızı / L"); may hold a buyer's engraving. */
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
  /** The code is null once its buyer is erased (a personal code can name them). */
  coupon_lines: list(z.object({ code: maybe, discount: amount })),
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

const label = textOf(LEGACY_DETAIL_CAPS.label)
const when = z.date().nullable()

/** The long form's columns (`legacy_order`), from a source that reads whole orders. */
export const legacyOrderFullSchema = z.object({
  status_code: z.enum(LEGACY_ORDER_STATUSES),
  /** The source's own status, a custom one too. */
  source_status: label,
  subtotal: amount.nullable(),
  discount_total: amount.nullable(),
  shipping_total: amount.nullable(),
  fee_total: amount.nullable(),
  tax_total: amount.nullable(),
  refunded_total: amount.nullable(),
  prices_include_tax: z.boolean().nullable(),
  payment_method: label.nullable(),
  shipping_method: label.nullable(),
  customer_note: maybe,
  paid_at: when,
  completed_at: when,
  /** When the source last changed it: a later run updates the row only from a newer one. */
  source_modified_at: when,
  detail: legacyOrderDetailSchema,
})
export type LegacyOrderFull = z.infer<typeof legacyOrderFullSchema>

/**
 * What a customer's copy of their data shows of an old order (KVKK,
 * adr/0041 §6): the short form and the long form's columns; never the
 * row's keys or erasure mark. Staff-only notes are left out of `detail`
 * (`exportedLegacyDetail`).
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
