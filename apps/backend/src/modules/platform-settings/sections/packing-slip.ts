import { z } from "@medusajs/framework/zod"
import { isCleanText } from "./define"

/**
 * What the packing slip (the paper in the box) adds or leaves out, under
 * `shipping.packing_slip`. Its defaults print the slip as it was before
 * these settings: the SKU column and the shopper's note on, every new
 * line off. Texts are plain text, printed as text (never markup).
 */
export interface PackingSlipSettings {
  /** A thank-you note at the slip's foot, in the shopper's language; empty: none. */
  thanks_tr: string
  /** The note for an order placed in English; empty: the Turkish one. */
  thanks_en: string
  /** Whether the shopper's own note at checkout prints. */
  customer_note: boolean
  /** Whether the lines' SKU column prints. */
  sku: boolean
  /** Whether each line prints its product's small picture. */
  images: boolean
  /** Whether the order number prints as a Code 128 barcode too. */
  barcode: boolean
  /** Whether the slip says how to return: the shop's return page as a link and a QR code. */
  return_info: boolean
  /** The return page's path on the shop's own address (`/sayfa/iade`); empty: none. */
  return_path: string
  /** A short line for the next order ("Bir sonraki siparişinize %10: KOD"); empty: none. */
  coupon: string
}

export const PACKING_SLIP_TEXT_MAX = 280
export const PACKING_SLIP_COUPON_MAX = 120
export const PACKING_SLIP_PATH_MAX = 200

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine((value) => isCleanText(value), { message: "platform_settings.text_invalid" })

/**
 * A path on the shop's own address: it starts with one `/`, holds no
 * scheme, host, backslash, query or fragment, so the slip's link and QR
 * code can only point at the shop's storefront.
 */
export const isShopPath = (value: string): boolean =>
  value === "" ||
  (/^\/[A-Za-z0-9\-._~/%]*$/.test(value) && !value.includes("//") && !/%(2f|5c)/i.test(value))

export const packingSlipField = z
  .object({
    thanks_tr: text(PACKING_SLIP_TEXT_MAX),
    thanks_en: text(PACKING_SLIP_TEXT_MAX),
    customer_note: z.boolean(),
    sku: z.boolean(),
    images: z.boolean(),
    barcode: z.boolean(),
    return_info: z.boolean(),
    return_path: z
      .string()
      .trim()
      .max(PACKING_SLIP_PATH_MAX)
      .refine(isShopPath, { message: "shipping.return_path_invalid" }),
    coupon: text(PACKING_SLIP_COUPON_MAX),
  })
  .strict()

export const PACKING_SLIP_DEFAULTS: PackingSlipSettings = {
  thanks_tr: "",
  thanks_en: "",
  customer_note: true,
  sku: true,
  images: false,
  barcode: false,
  return_info: false,
  return_path: "",
  coupon: "",
}
