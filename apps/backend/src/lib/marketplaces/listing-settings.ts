import { z } from "@medusajs/framework/zod"
import { remoteIdSchema } from "./types"

/**
 * What every listing of a channel takes (T-P3; `marketplace_channel.
 * listing_settings`): the VAT rate sent when the product has none of its
 * own (`productVatRate`; Trendyol 0, 1, 10, 20)
 * and the carrier's id on the marketplace (Trendyol `cargoCompanyId`,
 * required for a new listing). Unsaved, the rate is 20 and no carrier:
 * the pre-send check names the missing carrier.
 */
export const VAT_RATES = [0, 1, 10, 20] as const

export const listingSettingsSchema = z
  .object({
    vat_rate: z
      .number()
      .int()
      .refine((rate) => (VAT_RATES as readonly number[]).includes(rate), {
        message: "marketplaces.vat_rate_unknown",
      })
      .default(20),
    cargo_company_id: remoteIdSchema.nullable().default(null),
  })
  .strict()

export type ListingSettings = z.infer<typeof listingSettingsSchema>

/** The stored settings, read leniently: anything unreadable is the default. */
export function listingSettingsOf(stored: unknown): ListingSettings {
  const parsed = listingSettingsSchema.safeParse(stored ?? {})
  return parsed.success ? parsed.data : listingSettingsSchema.parse({})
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
