import { z } from "@medusajs/framework/zod"
import { FULFILLMENT_MODES } from "./fulfillment"
import { INVOICE_BY, INVOICE_DELIVERY } from "./invoice"
import { remoteIdSchema } from "./types"

/**
 * What every listing of a channel takes (`marketplace_channel.
 * listing_settings`). T-P3: the VAT rate sent when the product has none of
 * its own (`productVatRate`; Trendyol 0, 1, 10, 20) and the carrier's id on
 * the marketplace (Trendyol `cargoCompanyId`, required for a new listing).
 * T-P4 (pazaryeri.md §5, standard §3): the channel's price rule (a percent
 * and a fixed kuruş amount added to our lira price, then rounded up) and
 * its stock buffer (units held back from the channel). Unsaved: rate 20,
 * no carrier, no rule, no buffer.
 */
export const VAT_RATES = [0, 1, 10, 20] as const

/** How a ruled price is rounded: never down (the rule's margin stays). */
export const PRICE_ROUNDINGS = ["none", "whole", "x90", "x99"] as const
export type PriceRounding = (typeof PRICE_ROUNDINGS)[number]

/** A price rule's percent, −50 to 300, two decimals (the channel's and a listing's own alike). */
export const pricePercentSchema = z
  .number()
  .min(-50)
  .max(300)
  .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, {
    message: "marketplaces.price_percent_invalid",
  })

const fields = {
  vat_rate: z
    .number()
    .int()
    .refine((rate) => (VAT_RATES as readonly number[]).includes(rate), {
      message: "marketplaces.vat_rate_unknown",
    }),
  cargo_company_id: remoteIdSchema.nullable(),
  /** Added to the price, −50 to 300, two decimals. */
  price_percent: pricePercentSchema,
  /** Kuruş added after the percent (−10,000 ₺ to 100,000 ₺). */
  price_fixed: z.number().int().min(-1_000_000).max(10_000_000),
  price_rounding: z.enum(PRICE_ROUNDINGS),
  /** Units kept back: the channel gets what is sellable less this. */
  stock_buffer: z.number().int().min(0).max(100_000),
  /**
   * How the channel's parcels travel (T-P7a): the marketplace's agreed
   * carrier (its tracking number and label) or the shop's own (its number
   * sent to the marketplace). New packages take it; one already prepared
   * keeps its own.
   */
  fulfillment_mode: z.enum(FULFILLMENT_MODES),
  /**
   * Who invoices the channel's orders (T-P7b): our e-invoice (`ours`, its
   * number and document sent to the marketplace) or the shop elsewhere
   * (`external`, the number and a PDF typed on the order). An order abroad
   * is invoiced elsewhere whatever this says (owner, 2026-12-01).
   */
  invoice_by: z.enum(INVOICE_BY),
  /** How our invoice reaches the marketplace: a lasting link to its PDF, or the PDF itself. */
  invoice_delivery: z.enum(INVOICE_DELIVERY),
}

const DEFAULTS = {
  vat_rate: 20,
  cargo_company_id: null,
  price_percent: 0,
  price_fixed: 0,
  price_rounding: "none",
  stock_buffer: 0,
  fulfillment_mode: "marketplace_label",
  invoice_by: "external",
  invoice_delivery: "link",
} as const

/** The whole settings, as read and as answered. */
export const listingSettingsSchema = z.object({
  vat_rate: fields.vat_rate.default(DEFAULTS.vat_rate),
  cargo_company_id: fields.cargo_company_id.default(DEFAULTS.cargo_company_id),
  price_percent: fields.price_percent.default(DEFAULTS.price_percent),
  price_fixed: fields.price_fixed.default(DEFAULTS.price_fixed),
  price_rounding: fields.price_rounding.default(DEFAULTS.price_rounding),
  stock_buffer: fields.stock_buffer.default(DEFAULTS.stock_buffer),
  fulfillment_mode: fields.fulfillment_mode.default(DEFAULTS.fulfillment_mode),
  invoice_by: fields.invoice_by.default(DEFAULTS.invoice_by),
  invoice_delivery: fields.invoice_delivery.default(DEFAULTS.invoice_delivery),
})

export type ListingSettings = z.infer<typeof listingSettingsSchema>

/**
 * A save: only the fields sent change, the rest keep their stored value (a
 * panel that knows T-P3's two fields does not reset the price rule).
 */
export const listingSettingsInputSchema = z
  .object({
    vat_rate: fields.vat_rate.optional(),
    cargo_company_id: fields.cargo_company_id.optional(),
    price_percent: fields.price_percent.optional(),
    price_fixed: fields.price_fixed.optional(),
    price_rounding: fields.price_rounding.optional(),
    stock_buffer: fields.stock_buffer.optional(),
    fulfillment_mode: fields.fulfillment_mode.optional(),
    invoice_by: fields.invoice_by.optional(),
    invoice_delivery: fields.invoice_delivery.optional(),
  })
  .strict()

export type ListingSettingsInput = z.infer<typeof listingSettingsInputSchema>

/**
 * The stored settings, read leniently field by field: an unreadable field
 * is its default, the others stand; keys of other features are left out
 * here and kept in the row.
 */
export function listingSettingsOf(stored: unknown): ListingSettings {
  const raw = (typeof stored === "object" && stored !== null ? stored : {}) as Record<
    string,
    unknown
  >
  const out: Record<string, unknown> = {}
  for (const [key, schema] of Object.entries(fields)) {
    const parsed = (schema as z.ZodType).safeParse(raw[key])
    out[key] = parsed.success ? parsed.data : DEFAULTS[key as keyof typeof DEFAULTS]
  }
  return out as ListingSettings
}

/** The stored row after a save: other features' keys kept, the sent fields over the stored ones. */
export function mergedListingSettings(
  stored: unknown,
  input: ListingSettingsInput
): Record<string, unknown> {
  const raw = (typeof stored === "object" && stored !== null ? stored : {}) as Record<
    string,
    unknown
  >
  const defined = Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined)
  )
  return { ...raw, ...listingSettingsOf(raw), ...defined }
}

/** The shop's KDV rates as a listing reads them: the rate bound to each product type, and the default. */
export interface ShopVatRates {
  byType: ReadonlyMap<string, number>
  fallback: number | null
}

/**
 * A product's own VAT rate (adr/0007: a rate stands on a product type,
 * the default on the rest): its type's rate, else the shop's default; null
 * when there is none or the marketplace does not take it (Trendyol 0, 1,
 * 10, 20), and the channel's `vat_rate` is sent instead.
 */
export function productVatRate(typeId: string | null, rates: ShopVatRates): number | null {
  const rate = (typeId ? rates.byType.get(typeId) : undefined) ?? rates.fallback
  return rate !== null && (VAT_RATES as readonly number[]).includes(rate) ? rate : null
}
