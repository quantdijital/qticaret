import { z } from "@medusajs/framework/zod"
import { LEGACY_AMOUNT } from "../legacy-order"

/**
 * WooCommerce REST v3 records as a move reads them (woocommerce.github.io/
 * woocommerce-rest-api-docs: customers, orders, order refunds and notes).
 * Only the fields a move keeps are named; every other field the site sends
 * (the buyer's IP address and browser, the order key, the payment's
 * transaction id, the cart hash) is stripped here, before anything maps
 * it, and so can never reach the archive. Each record is checked alone: a
 * bad one is a problem of its own, never the page's.
 */

const str = (max: number) => z.string().max(max)
// WooCommerce sends "" for an empty field, sometimes null
const loose = (max: number) => str(max).nullish()
const id = z.number().int().nonnegative()
/** `2024-01-01T09:30:00`: a `*_gmt` field, UTC without a zone. */
const gmt = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/)
  .nullish()
/** Money as WooCommerce writes it: text ("1249.90"); a number in a few places (`price`). */
const money = z.union([z.string().max(32), z.number()]).nullish()

const meta = z.object({
  key: str(255),
  value: z.unknown(),
  display_key: loose(255),
  display_value: z.unknown().optional(),
})
const metaList = z.array(meta).max(500).default([])

export const wooAddress = z.object({
  first_name: loose(200),
  last_name: loose(200),
  company: loose(200),
  address_1: loose(500),
  address_2: loose(500),
  city: loose(200),
  state: loose(100),
  postcode: loose(20),
  country: loose(2),
  email: loose(320),
  phone: loose(32),
})
export type WooAddress = z.infer<typeof wooAddress>

export const wooCustomer = z.object({
  id: id.refine((value) => value > 0),
  date_created_gmt: gmt,
  email: str(320),
  first_name: loose(200),
  last_name: loose(200),
  role: loose(64),
  billing: wooAddress.nullish(),
  shipping: wooAddress.nullish(),
})
export type WooCustomer = z.infer<typeof wooCustomer>

const lineItem = z.object({
  name: loose(2000),
  product_id: id.nullish(),
  variation_id: id.nullish(),
  quantity: z.number().int().min(0).max(1_000_000),
  sku: loose(200),
  subtotal: money,
  total: money,
  total_tax: money,
  price: money,
  meta_data: metaList,
})
export type WooLineItem = z.infer<typeof lineItem>

export const wooOrder = z.object({
  id: id.refine((value) => value > 0),
  number: loose(64),
  status: str(200),
  currency: str(3),
  prices_include_tax: z.boolean().nullish(),
  date_created_gmt: gmt,
  date_modified_gmt: gmt,
  date_paid_gmt: gmt,
  date_completed_gmt: gmt,
  customer_id: id.default(0),
  billing: wooAddress.nullish(),
  shipping: wooAddress.nullish(),
  payment_method_title: loose(500),
  customer_note: loose(20_000),
  total: money,
  total_tax: money,
  shipping_total: money,
  discount_total: money,
  line_items: z.array(lineItem).max(5_000).default([]),
  shipping_lines: z
    .array(z.object({ method_title: loose(2000), total: money, total_tax: money }))
    .max(1_000)
    .default([]),
  fee_lines: z
    .array(z.object({ name: loose(2000), total: money, total_tax: money }))
    .max(1_000)
    .default([]),
  coupon_lines: z
    .array(z.object({ code: loose(2000), discount: money }))
    .max(1_000)
    .default([]),
  tax_lines: z
    .array(
      z.object({
        label: loose(2000),
        rate_percent: z.number().min(0).max(100).nullish(),
        tax_total: money,
        shipping_tax_total: money,
      })
    )
    .max(1_000)
    .default([]),
  refunds: z
    .array(z.object({ id, reason: loose(20_000), total: money }))
    .max(1_000)
    .default([]),
  meta_data: metaList,
})
export type WooOrder = z.infer<typeof wooOrder>

export const wooRefund = z.object({
  id,
  date_created_gmt: gmt,
  amount: money,
  reason: loose(20_000),
})
export type WooRefund = z.infer<typeof wooRefund>

export const wooNote = z.object({
  id,
  date_created_gmt: gmt,
  note: str(50_000),
  customer_note: z.boolean().default(false),
})
export type WooNote = z.infer<typeof wooNote>

export const wooProductKind = z.object({
  id,
  type: loose(64),
  virtual: z.boolean().nullish(),
  downloadable: z.boolean().nullish(),
})
export type WooProductKind = z.infer<typeof wooProductKind>

/** A `*_gmt` field as a date; none for empty or bent. */
export function gmtDate(value: string | null | undefined): Date | null {
  if (!value) {
    return null
  }
  const date = new Date(`${value}Z`)
  return Number.isNaN(date.getTime()) ? null : date
}

const SCALE = 1_000_000n

/**
 * Money as exact text ("1249.90"), the source's digits kept; a number
 * (`price`) to at most six places. Null for empty or anything that is no
 * amount.
 */
export function amountOf(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined || value === "") {
    return null
  }
  const text =
    typeof value === "number"
      ? Number.isFinite(value)
        ? value.toFixed(6).replace(/\.?0+$/, "")
        : ""
      : value.trim()
  return LEGACY_AMOUNT.test(text) ? text : null
}

const toScaled = (value: string): bigint => {
  const negative = value.startsWith("-")
  const [whole = "0", part = ""] = value.replace(/^-/, "").split(".")
  const scaled = BigInt(whole) * SCALE + BigInt(part.padEnd(6, "0").slice(0, 6))
  return negative ? -scaled : scaled
}

const fromScaled = (value: bigint): string => {
  const negative = value < 0n
  const abs = negative ? -value : value
  const whole = abs / SCALE
  const part = (abs % SCALE).toString().padStart(6, "0").replace(/0+$/, "").padEnd(2, "0")
  return `${negative ? "-" : ""}${whole.toString()}.${part}`
}

/** The exact sum of amounts (`amountOf` texts); "0.00" for none. */
export const sumAmounts = (values: readonly string[]): string =>
  fromScaled(values.reduce((sum, value) => sum + toScaled(value), 0n))

/** An amount without its sign (a refund's "-50.00" → "50.00"). */
export const unsigned = (value: string): string => value.replace(/^-/, "")
