import { z } from "@medusajs/framework/zod"
import { remoteIdSchema } from "./types"

/**
 * What every listing of a channel takes (T-P3; `marketplace_channel.
 * listing_settings`): the VAT rate sent with it (Trendyol 0, 1, 10, 20)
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
