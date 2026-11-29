import type { RouteLocale } from "@qticaret/ui/routes"

/** The lira every Turkish page, and every page before foreign sales, prices in. */
export const LIRA = "try"

/**
 * One storefront language's market as the backend names it (`GET
 * /store/markets`, docs/24 D1-5): the region its carts are made in and
 * the currency its prices are asked and shown in.
 */
export interface StoreMarket {
  locale: string
  region_id: string
  currency_code: string
  international: boolean
}

/** The market a page prices in: its region, its currency (ISO 4217, lower case) and whether it is abroad. */
export interface Market {
  regionId: string
  currency: string
  international: boolean
}

/** The lira market: Turkish pages, and every page when the backend names no other. */
export const liraMarket = (regionId: string): Market => ({
  regionId,
  currency: LIRA,
  international: false,
})

const CURRENCY = /^[a-z]{3}$/

/**
 * The URL's market (K12): the language's own from the backend's list,
 * the lira one when the list names none or a malformed one. Never a
 * cookie, an IP or `Accept-Language`: the address alone decides.
 */
export function marketFor(
  markets: readonly StoreMarket[],
  locale: RouteLocale,
  lira: Market
): Market {
  const found = markets.find((market) => market.locale === locale)
  const currency = found?.currency_code.toLowerCase() ?? ""
  if (!found?.region_id || !CURRENCY.test(currency)) {
    return lira
  }
  return { regionId: found.region_id, currency, international: found.international }
}
