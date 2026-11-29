import "server-only"
import { cache } from "react"
import { ROUTE_DEFAULT_LOCALE } from "@qticaret/ui/routes"
import type { StoreRegion } from "@qticaret/types"
import { requestLocale } from "../i18n/request"
import { isStoreApiError } from "./errors"
import { LIRA, liraMarket, marketFor } from "./market-pick"
import type { Market, StoreMarket } from "./market-pick"
import { storeGet, storePublicGet } from "./server"

export type { Market } from "./market-pick"

let region: { value: StoreRegion; until: number } | undefined

/** The Turkish lira region: Turkish pages' prices and carts, and a Turkish address's cart anywhere. */
export async function liraRegion(): Promise<StoreRegion> {
  if (region && region.until > Date.now()) {
    return region.value
  }
  const { regions } = await storeGet<{ regions: StoreRegion[] }>("/store/regions", {
    fields: "id,name,currency_code",
    limit: 50,
  })
  // The lira region, never one marked the international market (docs/24 D1-1)
  const found = regions.find((each) => each.currency_code === LIRA)
  if (!found) {
    throw new Error("the backend has no Turkish lira region")
  }
  region = { value: found, until: Date.now() + 5 * 60 * 1000 }
  return found
}

/** The backend's markets, a minute old at most; none from a backend before them (a 404). */
async function storeMarkets(): Promise<StoreMarket[]> {
  try {
    const { markets } = await storePublicGet<{ markets?: StoreMarket[] }>("/store/markets")
    return Array.isArray(markets) ? markets : []
  } catch (error) {
    if (isStoreApiError(error)) {
      return []
    }
    throw error
  }
}

/**
 * The request's market (docs/24 D1-5, K12): Turkish pages are lira and
 * ask nothing more; a prefixed language's is the backend's for it, the
 * international region while the shop sells abroad. Once per request.
 */
export const requestMarket = cache(async (): Promise<Market> => {
  const locale = await requestLocale()
  const lira = liraMarket((await liraRegion()).id)
  if (locale === ROUTE_DEFAULT_LOCALE) {
    return lira
  }
  return marketFor(await storeMarkets(), locale, lira)
})
