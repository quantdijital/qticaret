import { CATALOG_LOCALE } from "../seo/locales"
import { INTERNATIONAL_MARKET } from "./region"

/** The lira a shop always sells in, and Turkey's market (docs/24 §8.2 rule 1). */
export const LIRA = "try"

/** A region as the markets read it: its id, currency and the mark the sync gives the international one. */
export interface MarketRegionRow {
  id: string
  currency_code: string
  metadata?: Record<string, unknown> | null
}

/**
 * One storefront language's market (docs/24 D1-5, K12): the region its
 * carts are made in and the currency its prices, structured data and
 * events are in. The URL decides it, never a cookie or an IP.
 */
export interface StoreMarket {
  locale: string
  region_id: string
  currency_code: string
  international: boolean
}

export const isInternationalRegion = (row: MarketRegionRow): boolean =>
  row.metadata?.["market"] === INTERNATIONAL_MARKET

/** The shop's lira region: the first in lira that is not the international one. */
export const liraRegionOf = (rows: readonly MarketRegionRow[]): MarketRegionRow | null =>
  rows.find((row) => row.currency_code.toLowerCase() === LIRA && !isInternationalRegion(row)) ??
  null

/**
 * Each language's market: Turkish (the default, unprefixed) is always the
 * lira region; every other language is the international region while the
 * shop sells abroad (`open`), else lira too, so `/en` shows lira until
 * the setting, the platform's acknowledgement and fresh rates all hold.
 */
export function marketsOf(
  locales: readonly string[],
  lira: MarketRegionRow,
  international: MarketRegionRow | null,
  open: boolean
): StoreMarket[] {
  const abroad = open && international ? international : null
  return locales.map((locale) => {
    const region = locale !== CATALOG_LOCALE && abroad ? abroad : lira
    return {
      locale,
      region_id: region.id,
      currency_code: region.currency_code.toLowerCase(),
      international: region === abroad,
    }
  })
}
