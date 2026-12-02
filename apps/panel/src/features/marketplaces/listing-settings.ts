import { z } from "zod"
import type { ListingSettings } from "./listings-api"

/**
 * The listing settings' form (T-P3): the VAT rate as the select holds it
 * (text), the carrier's number typed, empty meaning none yet. The server
 * checks again (`lib/marketplaces/listing-settings.ts`).
 */
export const listingSettingsSchema = z.object({
  vat_rate: z.enum(["0", "1", "10", "20"]),
  cargo_company_id: z
    .string()
    .trim()
    .max(40, "marketplaces.listingSettings.cargoInvalid")
    .regex(/^[0-9]*$/, "marketplaces.listingSettings.cargoInvalid"),
})

export type ListingSettingsValues = z.infer<typeof listingSettingsSchema>

export const listingSettingsValues = (settings: ListingSettings): ListingSettingsValues => ({
  vat_rate:
    (["0", "1", "10", "20"] as const).find((rate) => rate === String(settings.vat_rate)) ?? "20",
  cargo_company_id: settings.cargo_company_id ?? "",
})

export const listingSettingsBody = (values: ListingSettingsValues): ListingSettings => ({
  vat_rate: Number(values.vat_rate),
  cargo_company_id: values.cargo_company_id.trim() === "" ? null : values.cargo_company_id.trim(),
})
