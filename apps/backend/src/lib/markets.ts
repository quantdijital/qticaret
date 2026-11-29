import { CATALOG_LOCALE } from "./seo/locales"

/**
 * The storefront's markets (docs/24 §5 row 8, §8): a language's URL is a
 * market, and the market fixes the currency, the countries it sells to and
 * whether its prices hold tax. `/` is Türkiye: TRY, tax included. `/en` is
 * the international market, which D1 opens; until then it has no currency
 * of its own and no countries, so nothing priced for it may go out.
 */

/** The currencies a market may price in (ISO 4217, as Google and Medusa write them). */
export type MarketCurrency = "TRY" | "USD" | "EUR"

/**
 * Whether the shop sells abroad ("Yurt dışı satış", docs/24 §6): the
 * setting D1 brings. TODO(D1): replace with that setting; until it exists
 * no market but Türkiye is live.
 */
export const foreignSalesLive = (): boolean => false

/** Markets priced in a currency of their own; none before D1. */
const MARKET_CURRENCIES: Readonly<Record<string, MarketCurrency>> = {}

/**
 * The currency a market's pages, JSON-LD and Merchant data price in: the
 * one place it is decided. TODO(D1): the international market's comes from
 * the store setting "Uluslararası para birimi" (USD by default); until D1
 * every market prices in lira, which is why `/en` stays unpublished.
 */
export function marketCurrency(locale: string): MarketCurrency {
  return MARKET_CURRENCIES[locale] ?? "TRY"
}

/**
 * The countries a market sells to (Google's `countries`, its shipping).
 * TODO(D1-1): the international region's countries; none until it exists.
 */
export function marketCountries(locale: string): string[] {
  return locale === CATALOG_LOCALE ? ["TR"] : []
}

/** Where prices go to Google without tax: the United States and Canada only (K21). */
const NET_PRICE_COUNTRIES: ReadonlySet<string> = new Set(["US", "CA"])

/**
 * Whether a market's prices go out with tax included (docs/24 §7 K21):
 * yes everywhere but the United States and Canada. A feed item's price is
 * what the shopper pays, tax included; a market selling there needs net
 * prices, which the catalogue does not have yet.
 */
export const pricesIncludeTax = (countries: readonly string[]): boolean =>
  !countries.some((country) => NET_PRICE_COUNTRIES.has(country))
