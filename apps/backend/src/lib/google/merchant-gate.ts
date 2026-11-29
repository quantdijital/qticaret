import { pricesIncludeTax } from "../markets"
import { CATALOG_LOCALE } from "../seo/locales"
import type { MerchantSource } from "./merchant"

/**
 * Whether a market's data source may hold products (docs/24 §3 C9, D1-7):
 * the Turkish one always; the English one only once the shop turned it on
 * (`marketing.merchant_en_enabled`) and sells abroad, because Merchant
 * Center's price must be the one the `/en` page shows in that market's
 * currency (K12), which D1 brings. A closed source's offers are removed.
 */

export type MerchantSourceBlock =
  /** The shop has not turned the source on. */
  | "setting_off"
  /** "Yurt dışı satış" is off, not acknowledged, or its rates are stale (`internationalMarket`). */
  | "foreign_sales_off"
  /** The market sells to no country yet (D1-1's region). */
  | "no_countries"
  /** The market sells where prices go net (US, Canada): none are kept (K21). */
  | "net_prices"

export type MerchantSourceGate = { open: true } | { open: false; reason: MerchantSourceBlock }

export interface MerchantGateSettings {
  merchant_en_enabled: boolean
}

export function merchantSourceGate(
  source: MerchantSource,
  settings: MerchantGateSettings,
  /** Whether the shop sells abroad now (`foreignSalesLive` of `internationalMarket`). */
  sellsAbroad = false
): MerchantSourceGate {
  if (source.locale === CATALOG_LOCALE) {
    return { open: true }
  }
  // English is the one other market a shop may turn on; another language waits for its own
  if (source.locale !== "en" || !settings.merchant_en_enabled) {
    return { open: false, reason: "setting_off" }
  }
  if (!sellsAbroad) {
    return { open: false, reason: "foreign_sales_off" }
  }
  if (source.countries.length === 0) {
    return { open: false, reason: "no_countries" }
  }
  if (!pricesIncludeTax(source.countries)) {
    return { open: false, reason: "net_prices" }
  }
  return { open: true }
}
