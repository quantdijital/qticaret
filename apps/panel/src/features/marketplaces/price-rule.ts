import { z } from "zod"
import type { ListingSettings } from "./listings-api"

/**
 * The channel's price rule and stock buffer form (T-P4): a percent and a
 * fixed lira amount added to our price, rounded up; units held back from
 * the channel. Typed as text; the server checks again and works the price
 * out itself (`lib/marketplaces/stock-price.ts`). The preview runs the
 * same rule on a sample price.
 */

export const PRICE_ROUNDINGS = ["none", "whole", "x90", "x99"] as const
export type PriceRounding = (typeof PRICE_ROUNDINGS)[number]

const P = "marketplaces.priceRule"

/** "12,50", "-3", "12.5" → 1250 kuruş; null when not a number. */
export function parseLira(text: string): number | null {
  const clean = text.trim().replace(/\s/g, "").replace(",", ".")
  if (!/^-?\d+(\.\d{1,2})?$/.test(clean)) {
    return null
  }
  return Math.round(Number(clean) * 100)
}

const percentText = z
  .string()
  .trim()
  .refine((text) => {
    const value = Number(text.replace(",", "."))
    return /^-?\d+([.,]\d{1,2})?$/.test(text) && value >= -50 && value <= 300
  }, `${P}.percentInvalid`)

export const priceRuleSchema = z.object({
  price_percent: percentText,
  price_fixed: z
    .string()
    .trim()
    .refine((text) => {
      const kurus = parseLira(text)
      return kurus !== null && kurus >= -1_000_000 && kurus <= 10_000_000
    }, `${P}.fixedInvalid`),
  price_rounding: z.enum(PRICE_ROUNDINGS),
  stock_buffer: z
    .string()
    .trim()
    .regex(/^\d{1,6}$/, `${P}.bufferInvalid`)
    .refine((text) => Number(text) <= 100_000, `${P}.bufferInvalid`),
})

export type PriceRuleValues = z.infer<typeof priceRuleSchema>

const liraText = (kurus: number) => {
  const sign = kurus < 0 ? "-" : ""
  const abs = Math.abs(kurus)
  const cents = abs % 100
  return `${sign}${String(Math.floor(abs / 100))}${cents ? `,${String(cents).padStart(2, "0")}` : ""}`
}

export const priceRuleValues = (settings: ListingSettings): PriceRuleValues => ({
  price_percent: String(settings.price_percent ?? 0).replace(".", ","),
  price_fixed: liraText(settings.price_fixed ?? 0),
  price_rounding: PRICE_ROUNDINGS.find((r) => r === settings.price_rounding) ?? "none",
  stock_buffer: String(settings.stock_buffer ?? 0),
})

/** Only the rule's fields: the VAT rate and the carrier stay as saved. */
export const priceRuleBody = (values: PriceRuleValues): Partial<ListingSettings> => ({
  price_percent: Number(values.price_percent.replace(",", ".")),
  price_fixed: parseLira(values.price_fixed) ?? 0,
  price_rounding: values.price_rounding,
  stock_buffer: Number(values.stock_buffer),
})

/** The server's rounding: upward to a whole lira or to ,90 / ,99; never down. */
export function roundPrice(kurus: number, rounding: PriceRounding): number {
  const exact = Math.round(kurus)
  if (rounding === "none") {
    return exact
  }
  if (rounding === "whole") {
    return Math.ceil(exact / 100) * 100
  }
  const candidate = Math.floor(exact / 100) * 100 + (rounding === "x90" ? 90 : 99)
  return candidate >= exact ? candidate : candidate + 100
}

/** The rule on a kuruş price, as the preview shows it; null when it comes to nothing. */
export function previewPrice(base: number, values: PriceRuleValues): number | null {
  const percent = Number(values.price_percent.replace(",", "."))
  const fixed = parseLira(values.price_fixed)
  if (!Number.isFinite(percent) || fixed === null) {
    return null
  }
  const ruled = roundPrice(base * (1 + percent / 100) + fixed, values.price_rounding)
  return ruled > 0 ? ruled : null
}

/** "1.234,50 ₺". */
export const formatLira = (kurus: number) =>
  new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" }).format(kurus / 100)
