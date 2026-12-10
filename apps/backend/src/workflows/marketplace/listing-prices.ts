import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { ListingStatus } from "../../lib/marketplaces/listing"
import type { ListingSettings } from "../../lib/marketplaces/listing-settings"
import { keptDaysLeft, keptListOf, keptPricesOf } from "../../lib/marketplaces/kept-prices"
import { turkeyDay } from "../../lib/marketplaces/price-reference"
import { applyPriceRule, listingOverrideOf, termsOf } from "../../lib/marketplaces/stock-price"
import type { ListingOverride } from "../../lib/marketplaces/stock-price"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { fromMedusaAmount } from "../../lib/money/medusa"
import type { MedusaAmount } from "../../lib/money/medusa"
import { sellingPrices } from "../pricing/selling-prices"
import { listingSettings, marketplaceOf } from "./listings-context"
import { storedKurus } from "./stock-data"

type Container = Pick<MedusaContainer, "resolve">

/**
 * A product's listings on a channel with their prices (T-P4, the price
 * override window): our price now, the channel's rule (or the listing's
 * own) applied to it as the stock run would, the price last sent. Read
 * only; the price is the server's, the window shows it and sends the
 * override alone.
 */

export interface ListingPrice {
  variant_id: string
  title: string
  sku: string | null
  status: ListingStatus
  /** The listing's own rule, buffer or price; null when the channel's rule applies. */
  price_override: ListingOverride | null
  /** Kuruş: what a shopper pays here now (a sale applied), else our own price. */
  base_price: number | null
  /** Kuruş: the sale price the rule makes of it; null when it comes to nothing. */
  price: number | null
  /** Kuruş: the sale price last sent. */
  last_sent_price: number | null
  /**
   * Kuruş: the marketplace's struck-through price the import kept, sent
   * beside `price` while that is the marketplace's own sale price; null otherwise.
   */
  marketplace_list_price: number | null
  /** Days the kept struck-through price still goes unchanged (review D4); null with none. */
  marketplace_list_days_left: number | null
}

/** The import's kept struck-through price as the price window shows it, while it applies. */
function keptShown(
  stored: unknown,
  fixedSale: number | null,
  today: string
): Pick<ListingPrice, "marketplace_list_price" | "marketplace_list_days_left"> {
  const list = keptListOf(stored, fixedSale, today)
  const kept = keptPricesOf(stored)
  return list !== null && kept
    ? { marketplace_list_price: list, marketplace_list_days_left: keptDaysLeft(kept, today) }
    : { marketplace_list_price: null, marketplace_list_days_left: null }
}

interface VariantRow {
  id: string
  title?: string | null
  sku?: string | null
  prices?:
    ({ amount: unknown; currency_code: string; price_list_id?: string | null } | null)[] | null
}

const kurus = (value: unknown): number | null => {
  if (value === null || value === undefined) {
    return null
  }
  try {
    return fromMedusaAmount(value as MedusaAmount, { allowRounding: true })
  } catch {
    return null
  }
}

/** The price the stock run sends for a listing: its fixed price, or the rule on our price. */
export function listingPriceOf(
  settings: ListingSettings,
  storedOverride: unknown,
  base: number | null
): number | null {
  const terms = termsOf(settings, listingOverrideOf(storedOverride))
  if (terms.fixedSale !== null) {
    return terms.fixedSale
  }
  return base === null ? null : applyPriceRule(base, terms.rule)
}

export async function productListingPrices(
  container: Container,
  channel: MarketplaceChannelName,
  productId: string
): Promise<ListingPrice[]> {
  const rows = await marketplaceOf(container).listMarketplaceListings(
    { channel, market: DEFAULT_MARKET, product_id: productId },
    {
      select: ["variant_id", "status", "price_override", "marketplace_prices", "last_sent_price"],
      order: { created_at: "ASC" },
    }
  )
  if (rows.length === 0) {
    return []
  }
  const ids = rows.map((row) => row.variant_id)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const [settings, { data }, selling] = await Promise.all([
    listingSettings(container, channel),
    query.graph({
      entity: "product_variant",
      fields: [
        "id",
        "title",
        "sku",
        "prices.amount",
        "prices.currency_code",
        "prices.price_list_id",
      ],
      filters: { id: ids },
    }),
    sellingPrices(container as MedusaContainer, ids, "try"),
  ])
  const today = turkeyDay(new Date())
  const variants = new Map((data as VariantRow[]).map((row) => [row.id, row]))
  const sellingById = new Map(
    selling.map((row) => [row.id, kurus(row.calculated_price?.calculated_amount)])
  )
  return rows.map((row) => {
    const variant = variants.get(row.variant_id)
    const own = (variant?.prices ?? []).find(
      (price) => price?.currency_code.toLowerCase() === "try" && !price.price_list_id
    )
    const base = sellingById.get(row.variant_id) ?? kurus(own?.amount)
    const override = listingOverrideOf(row.price_override)
    return {
      variant_id: row.variant_id,
      title: variant?.title ?? row.variant_id,
      sku: variant?.sku ?? null,
      status: row.status,
      price_override: Object.keys(override).length > 0 ? override : null,
      base_price: base,
      price: listingPriceOf(settings, row.price_override, base),
      last_sent_price: storedKurus(row.last_sent_price),
      ...keptShown(row.marketplace_prices, override.sale_price ?? null, today),
    }
  })
}
