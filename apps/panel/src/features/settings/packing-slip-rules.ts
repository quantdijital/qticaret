import { z } from "zod"
import type { PackingSlipView } from "@/features/orders/api/packing"
import {
  PACKING_SLIP_COUPON_MAX,
  PACKING_SLIP_PATH_MAX,
  PACKING_SLIP_TEXT_MAX,
} from "@/features/settings/api/sections"
import type { PackingSlipSettings } from "@/features/settings/api/sections"

const S = "settings.shipping.slip"

/**
 * A path on the shop's own address, as the server takes it
 * (`packing-slip.ts`): one leading `/`, no host, scheme, query or fragment.
 */
export const isShopPath = (value: string): boolean =>
  value === "" ||
  (/^\/[A-Za-z0-9\-._~/%]*$/.test(value) && !value.includes("//") && !/%(2f|5c)/i.test(value))

// No control characters (a line break among them): the server refuses them too
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/

const text = (max: number) =>
  z
    .string()
    .refine((value) => value.trim().length <= max, `${S}.tooLong`)
    .refine((value) => !CONTROL.test(value), `${S}.textInvalid`)

/** The card's fields: what the server checks, said before the save. */
export const packingSlipSchema = z
  .object({
    prices: z.boolean(),
    thanks_tr: text(PACKING_SLIP_TEXT_MAX),
    thanks_en: text(PACKING_SLIP_TEXT_MAX),
    customer_note: z.boolean(),
    sku: z.boolean(),
    images: z.boolean(),
    barcode: z.boolean(),
    return_info: z.boolean(),
    return_path: z
      .string()
      .refine((value) => value.trim().length <= PACKING_SLIP_PATH_MAX, `${S}.tooLong`)
      .refine((value) => isShopPath(value.trim()), `${S}.returnPathInvalid`),
    coupon: text(PACKING_SLIP_COUPON_MAX),
  })
  .superRefine((values, ctx) => {
    if (values.return_info && values.return_path.trim() === "") {
      ctx.addIssue({ code: "custom", path: ["return_path"], message: `${S}.returnPathRequired` })
    }
  })

export type PackingSlipValues = z.infer<typeof packingSlipSchema>

/** The limit a field's "too long" message names. */
export const SLIP_LIMITS = {
  thanks_tr: PACKING_SLIP_TEXT_MAX,
  thanks_en: PACKING_SLIP_TEXT_MAX,
  coupon: PACKING_SLIP_COUPON_MAX,
  return_path: PACKING_SLIP_PATH_MAX,
} as const

/** The slip's settings as the print page gets them, the return page on a sample address. */
export function previewSlipOf(settings: PackingSlipSettings, host: string): PackingSlipView {
  const { return_info, return_path, ...rest } = settings
  const path = return_path.trim()
  return {
    ...rest,
    thanks_tr: rest.thanks_tr.trim(),
    thanks_en: rest.thanks_en.trim(),
    coupon: rest.coupon.trim(),
    return_url: return_info && path !== "" && isShopPath(path) ? `https://${host}${path}` : null,
  }
}
