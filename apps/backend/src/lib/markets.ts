import { CATALOG_LOCALE } from "./seo/locales"

/**
 * The storefront's markets (docs/24 §5 row 8, §8): a language's URL is a
 * market, and the market fixes the currency, the countries it sells to and
 * whether its prices hold tax. `/` is Türkiye: TRY, tax included. `/en` is
 * the international market (D1): the "Yurt dışı satış" setting's currency
 * and its region's countries, priced from the converted prices the rate
 * job writes. Pure: what the shop sells abroad is read once per run
 * (`workflows/international/market.ts`) and handed in.
 */

/** The currencies a market may price in (ISO 4217, as Google and Medusa write them). */
export type MarketCurrency = "TRY" | "USD" | "EUR"

/** Türkiye's country code (ISO 3166-1, as Google writes it): never the international market's. */
const TURKEY = "TR"

/** What the shop sells abroad now, read from its international settings and region. */
export interface InternationalMarket {
  /**
   * Whether the shop sells abroad and may be paid now ("Yurt dışı satış"
   * on, the platform's acknowledgement in force, the rates fresh).
   */
  live: boolean
  /** "Uluslararası para birimi". */
  currency: MarketCurrency
  /** The international region's countries, upper case; never Türkiye. */
  countries: readonly string[]
}

/** No foreign sales: what every market but Türkiye is before the shop sells abroad. */
export const CLOSED_MARKET: InternationalMarket = { live: false, currency: "TRY", countries: [] }

/** The shop's international market, from its setting's currency and its region's countries. */
export function internationalMarketOf(
  live: boolean,
  currency: string,
  countries: readonly (string | null | undefined)[]
): InternationalMarket {
  const upper = currency.toUpperCase()
  return {
    live,
    currency: upper === "USD" || upper === "EUR" ? upper : "TRY",
    countries: [
      ...new Set(
        countries.flatMap((country) => {
          const code = (country ?? "").trim().toUpperCase()
          return code && code !== TURKEY ? [code] : []
        })
      ),
    ].sort(),
  }
}

/** Whether the shop sells abroad (docs/24 §6): its international market is live. */
export const foreignSalesLive = (market: InternationalMarket = CLOSED_MARKET): boolean =>
  market.live

/**
 * The currency a market's pages, JSON-LD and Merchant data price in: the
 * one place it is decided. Türkiye's is lira; another market's is the
 * international setting's ("Uluslararası para birimi", USD by default).
 */
export function marketCurrency(
  locale: string,
  market: InternationalMarket = CLOSED_MARKET
): MarketCurrency {
  return locale === CATALOG_LOCALE ? "TRY" : market.currency
}

/** The countries a market sells to (Google's `countries`): the international region's, never Türkiye. */
export function marketCountries(
  locale: string,
  market: InternationalMarket = CLOSED_MARKET
): string[] {
  return locale === CATALOG_LOCALE
    ? [TURKEY]
    : market.countries.filter((country) => country !== TURKEY)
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
