import type { MedusaContainer } from "@medusajs/framework/types"
import { logger } from "../../lib/logging"
import { keptFate } from "../../lib/marketplaces/kept-prices"
import type { KeptFate } from "../../lib/marketplaces/kept-prices"
import { listingOverrideOf } from "../../lib/marketplaces/stock-price"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { marketplaceOf } from "./listings-context"
import type { StockListing } from "./stock-data"

type Container = Pick<MedusaContainer, "resolve">

export interface KeptDrop {
  id: string
  reason: Exclude<KeptFate, "none" | "kept">
}

/**
 * The import's kept marketplace prices on a listing that no longer apply
 * (past `REFERENCE_DAYS`, unreadable, or its sale price changed): dropped
 * for good, the rule and the ten-day cap price it from now on (review C1).
 */
export function keptDropOf(
  listing: Pick<StockListing, "id" | "price_override" | "marketplace_prices">,
  today: string
): KeptDrop | null {
  const fixedSale = listingOverrideOf(listing.price_override).sale_price ?? null
  const fate = keptFate(listing.marketplace_prices, fixedSale, today)
  return fate === "expired" || fate === "price_changed" ? { id: listing.id, reason: fate } : null
}

/** Clears the pairs and leaves a trace of how many went and why (review D4). */
export async function dropKeptPrices(
  container: Container,
  channel: MarketplaceChannelName,
  drops: readonly KeptDrop[]
): Promise<void> {
  if (drops.length === 0) {
    return
  }
  await marketplaceOf(container).updateMarketplaceListings(
    drops.map((drop) => ({ id: drop.id, marketplace_prices: null }))
  )
  for (const reason of ["expired", "price_changed"] as const) {
    const count = drops.filter((drop) => drop.reason === reason).length
    if (count > 0) {
      logger.info({ event: "marketplaces.kept_list_price_dropped", channel, reason, count })
    }
  }
}
