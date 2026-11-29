import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  LIRA,
  isInternationalRegion,
  liraRegionOf,
  marketsOf,
} from "../../lib/international/markets"
import type { MarketRegionRow, StoreMarket } from "../../lib/international/markets"
import { CATALOG_LOCALE, STOREFRONT_LOCALES } from "../../lib/seo/locales"
import { internationalSalesOpen } from "./gate"

async function regionRows(container: MedusaContainer): Promise<MarketRegionRow[]> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "region",
    fields: ["id", "currency_code", "metadata"],
  })
  return data as MarketRegionRow[]
}

/**
 * Every storefront language's market (docs/24 D1-5): the international
 * region for a prefixed language only while foreign sales are open
 * (`internationalSalesOpen`: the setting, the platform's acknowledgement,
 * rates young enough), so a page never shows a currency the cart could
 * not be paid in. Empty without a lira region (a shop not set up).
 */
export async function storeMarkets(container: MedusaContainer): Promise<StoreMarket[]> {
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
