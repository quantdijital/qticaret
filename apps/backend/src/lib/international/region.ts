import { CARD_PROVIDER_IDS } from "../payments/card-providers"
import type { InternationalSettings } from "../../modules/platform-settings/sections"
import { TURKEY } from "../../modules/platform-settings/sections/international"

/** How the international region is told apart from the shop's other regions. */
export const INTERNATIONAL_MARKET = "international"
export const INTERNATIONAL_REGION_NAME = "International"

/**
 * The international region's prices are tax-inclusive (docs/24 §5 row 8,
 * §8.1): the price on the `/en` product page is what the customer pays to
 * the shop, as Merchant Center wants it (K21) and as the shown price and
 * JSON-LD must agree (K12). An export carries no KDV (ETGB, §8.2 rule 11),
 * so no tax line is added; a service used in Turkey (a tour, rule 12) has
 * its KDV inside the price, as in Turkey. Customs and the destination's
 * taxes are the buyer's (DAP), told at checkout (D1-5); the accountant's
 * question docs/mali-musavir-sorulari.md §8.4 may change this.
 */
export const INTERNATIONAL_TAX_INCLUSIVE = true

export interface CountryRow {
  iso_2: string
  region_id: string | null
}

export interface RegionData {
  name: string
  currency_code: string
  countries: string[]
  automatic_taxes: boolean
  is_tax_inclusive: boolean
  payment_providers: string[]
  metadata: Record<string, unknown>
}

/** What the sync does: create the region, update it, or nothing (off and none yet). */
export type RegionPlan =
  | { action: "create"; data: RegionData; skipped: string[] }
  | { action: "update"; id: string; data: RegionData; skipped: string[] }
  | { action: "none" }

/** Refuses a country list with Turkey in it: Turkey belongs to the TRY region only (§8.2 rule 1). */
export function assertWithoutTurkey(countries: readonly string[]): void {
  if (countries.some((code) => code.toLowerCase() === TURKEY)) {
    throw new Error("international.turkey_not_allowed")
  }
}

/**
 * The international region's countries: the shop's list, or every country
 * but Turkey, less any another region already holds (a country is in one
 * region at most). Those left out are returned to be logged.
 */
export function regionCountries(
  wanted: readonly string[] | null,
  all: readonly CountryRow[],
  regionId: string | null
): { countries: string[]; skipped: string[] } {
  const holder = new Map(all.map((row) => [row.iso_2.toLowerCase(), row.region_id]))
  const asked = (wanted ?? [...holder.keys()]).map((code) => code.toLowerCase())
  const countries: string[] = []
  const skipped: string[] = []
  for (const code of asked) {
    if (code === TURKEY) {
      continue
    }
    const owner = holder.get(code)
    if (owner === undefined || (owner !== null && owner !== regionId)) {
      skipped.push(code)
      continue
    }
    countries.push(code)
  }
  assertWithoutTurkey(countries)
  return { countries: countries.sort(), skipped }
}

/**
 * The region the settings ask for. Off: an existing region keeps its
 * currency and record (orders refer to it) but loses its countries, so no
 * address resolves to it; none is created.
 */
export function planRegion(
  settings: InternationalSettings,
  existing: { id: string } | null,
  all: readonly CountryRow[]
): RegionPlan {
  if (!settings.international_sales) {
    return existing
      ? {
          action: "update",
          id: existing.id,
          data: { ...regionData(settings, []), countries: [] },
          skipped: [],
        }
      : { action: "none" }
  }
  const { countries, skipped } = regionCountries(settings.countries, all, existing?.id ?? null)
  const data = regionData(settings, countries)
  return existing
    ? { action: "update", id: existing.id, data, skipped }
    : { action: "create", data, skipped }
}

function regionData(settings: InternationalSettings, countries: string[]): RegionData {
  return {
    name: INTERNATIONAL_REGION_NAME,
    currency_code: settings.currency,
    countries,
    automatic_taxes: true,
    is_tax_inclusive: INTERNATIONAL_TAX_INCLUSIVE,
    payment_providers: [CARD_PROVIDER_IDS[settings.card_provider]],
    metadata: { market: INTERNATIONAL_MARKET },
  }
}
