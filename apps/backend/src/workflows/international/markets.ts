import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  LIRA,
  isInternationalRegion,
  liraRegionOf,
  marketsOf,
} from "../../lib/international/markets"
import type { MarketRegionRow, StoreMarket } from "../../lib/international/markets"
import { createTtlCache } from "../../lib/cache"
import { CATALOG_LOCALE, STOREFRONT_LOCALES } from "../../lib/seo/locales"
import { internationalSalesOpen } from "./gate"

async function regionRows(container: MedusaContainer): Promise<MarketRegionRow[]> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "region",
    fields: ["id", "currency_code", "metadata"],
  })
  const rows = data as MarketRegionRow[]
  return rows
}

/**
 * Kept a minute in process (security review of PR #542, L1): `/store/markets`
 * is asked without signing in, on every page. One shop per process: one key.
 * A save of the international settings or the platform's plan forgets it
 * (`forgetStoreMarkets`); the cart and payment gates read fresh, never this.
 */
const marketsCache = createTtlCache<StoreMarket[]>({ ttlMs: 60_000, maxEntries: 1 })

/** Forgets the held markets: the international settings or the platform's acknowledgement changed. */
export function forgetStoreMarkets(): void {
  marketsCache.clear()
}

/**
 * Every storefront language's market (docs/24 D1-5): the international
 * region for a prefixed language only while foreign sales are open
 * (`internationalSalesOpen`: the setting, the platform's acknowledgement,
 * rates young enough), so a page never shows a currency the cart could
 * not be paid in. Empty without a lira region (a shop not set up).
 */
export function storeMarkets(container: MedusaContainer): Promise<StoreMarket[]> {
  return marketsCache("markets", () => readStoreMarkets(container))
}

async function readStoreMarkets(container: MedusaContainer): Promise<StoreMarket[]> {
  const rows = await regionRows(container)
  const lira = liraRegionOf(rows)
  if (!lira) {
    return []
  }
  const international = rows.find(isInternationalRegion) ?? null
  const open = international
    ? await internationalSalesOpen(container, international.currency_code.toLowerCase())
    : false
  return marketsOf(STOREFRONT_LOCALES, lira, international, open)
}

/**
 * The currency a page in `locale` prices in (its structured data, K12):
 * lira for Turkish without a query; the market's otherwise.
 */
export async function marketCurrency(container: MedusaContainer, locale: string): Promise<string> {
  if (locale === CATALOG_LOCALE) {
    return LIRA
  }
  const market = (await storeMarkets(container)).find((each) => each.locale === locale)
  return market?.currency_code ?? LIRA
}
