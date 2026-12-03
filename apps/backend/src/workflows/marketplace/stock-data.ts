import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, getVariantAvailability } from "@medusajs/framework/utils"
import type { PriceHistoryDay } from "../../lib/marketplaces/price-reference"
import { dayBefore, REFERENCE_DAYS } from "../../lib/marketplaces/price-reference"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { fromMedusaAmount } from "../../lib/money/medusa"
import type { MedusaAmount } from "../../lib/money/medusa"
import { sellingPrices } from "../pricing/selling-prices"
import { marketplaceOf } from "./listings-context"

type Container = Pick<MedusaContainer, "resolve">

/**
 * What T-P4's stock-price run reads (pazaryeri.md §5): a page of the
 * channel's listings, their variants' lira prices and sellable stock in the
 * channel's own sales channel, and the channel's price history. Read
 * again on every run, never cached: the stock sent is today's.
 */

export interface StockListing {
  id: string
  variant_id: string
  remote_key: string
  status: string
  stock_price_hash: string | null
  /** Kuruş, the sale price last sent. */
  last_sent_price: number | null
  /** Units, the stock last sent. */
  last_sent_stock: number | null
  price_override: unknown
  /** Adopted by the product import: no 0 before a stock went once (`awaitsFirstStock`). */
  zero_guard: boolean
  /** The import's kept marketplace prices (`kept-prices.ts`); null: none. */
  marketplace_prices: unknown
}

export interface VariantFacts {
  /** `manage_inventory`: an untracked variant is not sent (standard §4). */
  tracked: boolean
  /** Kuruş, our own lira price outside any price list. */
  own: number | null
  /** Kuruş, what a shopper pays now (a sale list or the variant's own sale applied). */
  selling: number | null
  /** Stocked less reserved over the sales channel's locations, per the variant's kit. */
  sellable: number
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

/**
 * A column of ours already in kuruş (`last_sent_price`, the history's
 * prices; numeric, read back as a number or text): never through
 * `fromMedusaAmount`, which takes lira (review C1: a sent price read as
 * lira grew a hundredfold on every run).
 */
export const storedKurus = (value: unknown): number | null => {
  if (value === null || value === undefined) {
    return null
  }
  const number = Math.round(Number(value))
  return Number.isFinite(number) ? number : null
}

/** A page of the channel's listings that take stock and price, by id after `after`. */
export async function stockListingsPage(
  container: Container,
  channel: MarketplaceChannelName,
  statuses: readonly string[],
  after: string | null,
  take: number
): Promise<StockListing[]> {
  const rows = await marketplaceOf(container).listMarketplaceListings(
    {
      channel,
      market: DEFAULT_MARKET,
      status: [...statuses],
      remote_key: { $ne: null },
      ...(after ? { id: { $gt: after } } : {}),
    },
    {
      select: [
        "id",
        "variant_id",
        "remote_key",
        "status",
        "stock_price_hash",
        "last_sent_price",
        "last_sent_stock",
        "price_override",
        "zero_guard",
        "marketplace_prices",
      ],
      order: { id: "ASC" },
      take,
    }
  )
  return rows.map((row) => ({
    id: row.id,
    variant_id: row.variant_id,
    remote_key: row.remote_key ?? "",
    status: row.status,
    stock_price_hash: row.stock_price_hash ?? null,
    last_sent_price: storedKurus(row.last_sent_price),
    last_sent_stock: row.last_sent_stock ?? null,
    price_override: row.price_override,
    zero_guard: row.zero_guard,
    marketplace_prices: row.marketplace_prices ?? null,
  }))
}

interface VariantRow {
  id: string
  manage_inventory?: boolean | null
  prices?:
    ({ amount: unknown; currency_code: string; price_list_id?: string | null } | null)[] | null
}

/** The variants' facts; a variant gone is missing from the map (its listing gets 0). */
export async function variantFacts(
  container: Container,
  variantIds: string[],
  salesChannelId: string
): Promise<Map<string, VariantFacts>> {
  const facts = new Map<string, VariantFacts>()
  if (variantIds.length === 0) {
    return facts
  }
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product_variant",
    fields: [
      "id",
      "manage_inventory",
      "prices.amount",
      "prices.currency_code",
      "prices.price_list_id",
    ],
    filters: { id: variantIds },
  })
  const [selling, availability] = await Promise.all([
    sellingPrices(container as MedusaContainer, variantIds, "try"),
    getVariantAvailability(query, { variant_ids: variantIds, sales_channel_id: salesChannelId }),
  ])
  const sellingById = new Map(
    selling.map((row) => [row.id, kurus(row.calculated_price?.calculated_amount)])
  )
  for (const row of data as VariantRow[]) {
    const own = (row.prices ?? []).find(
      (price) => price?.currency_code.toLowerCase() === "try" && !price.price_list_id
    )
    facts.set(row.id, {
      tracked: row.manage_inventory !== false,
      own: kurus(own?.amount),
      selling: sellingById.get(row.id) ?? null,
      sellable: Math.max(0, availability[row.id]?.availability ?? 0),
    })
  }
  return facts
}

/** The listings' history rows from the reference window's first day on. */
export async function historyOf(
  container: Container,
  channel: MarketplaceChannelName,
  listingIds: string[],
  today: string
): Promise<Map<string, PriceHistoryDay[]>> {
  const out = new Map<string, PriceHistoryDay[]>()
  if (listingIds.length === 0) {
    return out
  }
  const rows = await marketplaceOf(container).listMarketplacePriceHistories(
    {
      channel,
      market: DEFAULT_MARKET,
      listing_id: listingIds,
      day: { $gte: dayBefore(today, REFERENCE_DAYS) },
    },
    { select: ["listing_id", "day", "min_price", "last_price", "prev_price"] }
  )
  for (const row of rows) {
    const list = out.get(row.listing_id) ?? []
    list.push({
      day: row.day,
      min_price: storedKurus(row.min_price) ?? 0,
      last_price: storedKurus(row.last_price) ?? 0,
      prev_price: storedKurus(row.prev_price),
    })
    out.set(row.listing_id, list)
  }
  return out
}
