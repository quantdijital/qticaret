import type { ILockingModule, MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { ConflictError } from "../../lib/errors"
import type { BuildContext } from "../../lib/marketplaces/listing-build"
import type { ListingStatus } from "../../lib/marketplaces/listing"
import { listingSettingsOf } from "../../lib/marketplaces/listing-settings"
import type { ListingSettings } from "../../lib/marketplaces/listing-settings"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName, RemoteAttribute } from "../../lib/marketplaces/types"
import { MARKETPLACE_MODULE } from "../../modules/marketplace"
import type MarketplaceModuleService from "../../modules/marketplace/service"
import { isLockBusy } from "../pricing/price-history"

type Container = Pick<MedusaContainer, "resolve">

export const marketplaceOf = (container: Container) =>
  container.resolve<MarketplaceModuleService>(MARKETPLACE_MODULE)

/** A listing row as the workflows read it. */
export interface ListingRow {
  id: string
  product_id: string
  variant_id: string
  remote_key: string | null
  barcode: string | null
  status: ListingStatus
  submit_ref: string | null
  submitted_at: Date | null
  content_hash: string | null
  content_dirty_at: Date | null
  sent_title_digest: string | null
  remote_category_override: string | null
  /** The marketplace's group (Trendyol productMainId) the listing is under; an adopted one keeps the seller's. */
  remote_group_id?: string | null
  last_read_at: Date | null
  /** T-P4: what was last sent, and a batch still awaited (the remote is not read against it then). */
  last_sent_stock?: number | null
  last_sent_price?: unknown
  stock_batch_ref?: string | null
  /** Adopted by the product import; with `draft`, it waits for the shop's stock choice. */
  zero_guard?: boolean | null
}

export const LISTING_FIELDS = [
  "id",
  "product_id",
  "variant_id",
  "remote_key",
  "remote_group_id",
  "barcode",
  "status",
  "submit_ref",
  "submitted_at",
  "content_hash",
  "content_dirty_at",
  "sent_title_digest",
  "remote_category_override",
  "last_read_at",
  "last_sent_stock",
  "last_sent_price",
  "stock_batch_ref",
  "zero_guard",
] as const

export async function listingRows(
  container: Container,
  channel: MarketplaceChannelName,
  filters: Record<string, unknown>,
  take?: number
): Promise<ListingRow[]> {
  const rows = await marketplaceOf(container).listMarketplaceListings(
    { channel, market: DEFAULT_MARKET, ...filters },
    { select: [...LISTING_FIELDS], order: { updated_at: "ASC" }, ...(take ? { take } : {}) }
  )
  return rows
}

export async function listingSettings(
  container: Container,
  channel: MarketplaceChannelName
): Promise<ListingSettings> {
  const [row] = await marketplaceOf(container).listMarketplaceChannels(
    { channel, market: DEFAULT_MARKET },
    { select: ["listing_settings"], take: 1 }
  )
  return listingSettingsOf(row?.listing_settings)
}

/** The maps, the mapped leaves' cached attributes and the brand map: everything `buildListing` reads. */
export async function buildContextOf(
  container: Container,
  channel: MarketplaceChannelName,
  overrides: readonly string[]
): Promise<Omit<BuildContext, "rules" | "override" | "frozenKey" | "op" | "now">> {
  const marketplace = marketplaceOf(container)
  const [maps, brands, settings] = await Promise.all([
    marketplace.listMaps(channel),
    marketplace.listMarketplaceBrandMaps(
      { channel, market: DEFAULT_MARKET },
      { select: ["brand_id", "remote_id", "remote_name"] }
    ),
    listingSettings(container, channel),
  ])
  const leaves = [...maps.map((map) => map.remote_category_id), ...overrides]
  const cached = await marketplace.categoriesByRemoteId(channel, leaves)
  const attributes = new Map<string, RemoteAttribute[] | null>()
  for (const leaf of leaves) {
    attributes.set(leaf, cached.get(leaf)?.attributes ?? null)
  }
  return {
    maps: new Map(
      maps.map((map) => [
        map.category_id,
        {
          remote_category_id: map.remote_category_id,
          attribute_map: map.attribute_map,
        },
      ])
    ),
    attributes,
    brands: new Map(
      brands.map((brand) => [
        brand.brand_id,
        { remote_id: brand.remote_id ?? null, remote_name: brand.remote_name ?? null },
      ])
    ),
    settings: { vat_rate: settings.vat_rate, cargo_company_id: settings.cargo_company_id },
  }
}

/** The channel's listing key: a push, a batch poll and reconcile never write the rows together. */
export const listingsLock = (channel: MarketplaceChannelName) =>
  `marketplace:${channel}:${DEFAULT_MARKET}:listings`

/** Runs under the channel's listings key; held elsewhere for `waitSeconds`, 409 `marketplaces.listings_busy`. */
export async function underListingsLock<T>(
  container: Container,
  channel: MarketplaceChannelName,
  work: () => Promise<T>,
  waitSeconds = 30,
  /** How long the key holds a run that died; a push sizes it past its budget. */
  expireSeconds = 15 * 60
): Promise<T> {
  try {
    return await container
      .resolve<ILockingModule>(Modules.LOCKING)
      .execute(listingsLock(channel), work, { timeout: waitSeconds, expire: expireSeconds })
  } catch (error) {
    if (isLockBusy(error)) {
      throw new ConflictError("marketplaces.listings_busy", { cause: error })
    }
    throw error
  }
}
