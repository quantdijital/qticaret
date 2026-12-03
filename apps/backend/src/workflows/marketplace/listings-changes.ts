import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { ValidationError } from "../../lib/errors"
import { contentBaseline, isBaseline } from "../../lib/marketplaces/content-baseline"
import { mergedListingSettings } from "../../lib/marketplaces/listing-settings"
import type { ListingSettings, ListingSettingsInput } from "../../lib/marketplaces/listing-settings"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName, RemoteId } from "../../lib/marketplaces/types"
import { listingSettings, marketplaceOf } from "./listings-context"
import { loadSnapshots } from "./listings-data"
import { markStockDirty } from "./stock-dirty"
import { logger } from "../../lib/logging"
import { keptFate } from "../../lib/marketplaces/kept-prices"
import { turkeyDay } from "../../lib/marketplaces/price-reference"
import type { ListingOverride } from "../../lib/marketplaces/stock-price"

type Container = Pick<MedusaContainer, "resolve">

/** The statuses whose content was sent: an edit here makes them "değişiklik var". */
const SENT = ["pending_batch", "pending_approval", "active", "rejected", "needs_document", "error"]

/** Our product edited (its listings marked changed) or deleted (its listings paused). */
export async function markProductChanged(
  container: Container,
  productId: string,
  change: "edited" | "deleted",
  now: Date = new Date()
): Promise<void> {
  const marketplace = marketplaceOf(container)
  const rows = await marketplace.listMarketplaceListings(
    { product_id: productId, ...(change === "edited" ? { status: SENT } : {}) },
    { select: ["id", "status", "content_dirty_at", "content_hash"] }
  )
  // An adopted listing's content is our product as the import left it: unchanged, no change
  const current =
    change === "edited" && rows.some((row) => !row.content_dirty_at && isBaseline(row.content_hash))
      ? await baselineOf(container, productId)
      : null
  const updates = rows
    .filter((row) =>
      change === "deleted"
        ? row.status !== "paused"
        : !row.content_dirty_at && !(isBaseline(row.content_hash) && row.content_hash === current)
    )
    .map((row) =>
      change === "deleted"
        ? { id: row.id, status: "paused" as const }
        : { id: row.id, content_dirty_at: now }
    )
  if (updates.length > 0) {
    await marketplace.updateMarketplaceListings(updates)
  }
}

/** Our product's content digest now; null when it is gone. */
async function baselineOf(container: Container, productId: string): Promise<string | null> {
  const [product] = await loadSnapshots(container, [productId])
  return product ? contentBaseline(product) : null
}

/**
 * The listings the product import adopted start from our product as the
 * import left it (walk defect 1): called after the import's last write,
 * it also clears a "değişiklik var" the import's own events set already.
 */
export async function setContentBaseline(
  container: Container,
  productId: string,
  listingIds: readonly string[]
): Promise<void> {
  if (listingIds.length === 0) {
    return
  }
  const baseline = await baselineOf(container, productId)
  if (!baseline) {
    return
  }
  await marketplaceOf(container).updateMarketplaceListings(
    listingIds.map((id) => ({ id, content_hash: baseline, content_dirty_at: null }))
  )
}

/**
 * A product's own remote category over the mapping (standard §4,
 * `remote_category_override`), on every variant's row; the product's
 * variants get their draft rows if they had none. Null clears it.
 */
export async function setCategoryOverride(
  container: Container,
  channel: MarketplaceChannelName,
  productId: string,
  remoteCategoryId: RemoteId | null
): Promise<void> {
  const marketplace = marketplaceOf(container)
  if (remoteCategoryId !== null) {
    const cached = await marketplace.categoriesByRemoteId(channel, [remoteCategoryId])
    const leaf = cached.get(remoteCategoryId)
    if (!leaf) {
      throw new ValidationError("marketplaces.category_unknown", { field: "remote_category_id" })
    }
    if (!leaf.leaf) {
      throw new ValidationError("marketplaces.category_not_leaf", { field: "remote_category_id" })
    }
  }
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product_variant",
    fields: ["id"],
    filters: { product_id: productId },
  })
  const variants = (data as { id: string }[]).map((row) => row.id)
  if (variants.length === 0) {
    throw new ValidationError("marketplaces.listings_none", { field: "product_id" })
  }
  const rows = await marketplace.listMarketplaceListings(
    { channel, market: DEFAULT_MARKET, variant_id: variants },
    { select: ["id", "variant_id"] }
  )
  const have = new Set(rows.map((row) => row.variant_id))
  const missing = variants.filter((id) => !have.has(id))
  if (missing.length > 0) {
    await marketplace.createMarketplaceListings(
      missing.map((variant) => ({
        channel,
        market: DEFAULT_MARKET,
        product_id: productId,
        variant_id: variant,
        status: "draft" as const,
        remote_category_override: remoteCategoryId,
      }))
    )
  }
  if (rows.length > 0) {
    await marketplace.updateMarketplaceListings(
      rows.map((row) => ({
        id: row.id,
        remote_category_override: remoteCategoryId,
        content_dirty_at: new Date(),
      }))
    )
  }
}

/**
 * The channel's listing settings: the fields sent over the stored ones
 * (T-P4: a panel sending T-P3's two fields keeps the price rule; other
 * features' keys stay). A changed price rule or buffer brings the stock
 * run early: every listing's line is planned again, the changed ones sent.
 */
export async function saveListingSettings(
  container: Container,
  channel: MarketplaceChannelName,
  input: ListingSettingsInput
): Promise<ListingSettings> {
  const marketplace = marketplaceOf(container)
  const [row] = await marketplace.listMarketplaceChannels(
    { channel, market: DEFAULT_MARKET },
    { select: ["id", "listing_settings"], take: 1 }
  )
  const settings = mergedListingSettings(row?.listing_settings, input)
  if (row) {
    await marketplace.updateMarketplaceChannels({
      id: row.id,
      listing_settings: settings,
      stock_dirty_at: new Date(),
    })
  } else {
    await marketplace.createMarketplaceChannels({
      channel,
      market: DEFAULT_MARKET,
      listing_settings: settings,
    })
  }
  return listingSettings(container, channel)
}

export interface BrandMapInput {
  brand_id: string
  remote_id: RemoteId | null
  remote_name: string | null
}

/** One of our brands mapped (or unmapped: both null) on the channel. */
export async function putBrandMap(
  container: Container,
  channel: MarketplaceChannelName,
  input: BrandMapInput
): Promise<void> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "brand",
    fields: ["id"],
    filters: { id: input.brand_id },
  })
  if (data.length === 0) {
    throw new ValidationError("marketplaces.brand_unknown", { field: "brand_id" })
  }
  const marketplace = marketplaceOf(container)
  const [row] = await marketplace.listMarketplaceBrandMaps(
    { channel, market: DEFAULT_MARKET, brand_id: input.brand_id },
    { select: ["id"], take: 1 }
  )
  if (input.remote_id === null && input.remote_name === null) {
    if (row) {
      await marketplace.deleteMarketplaceBrandMaps(row.id)
    }
    return
  }
  const fields = { remote_id: input.remote_id, remote_name: input.remote_name }
  if (row) {
    await marketplace.updateMarketplaceBrandMaps({ id: row.id, ...fields })
  } else {
    await marketplace.createMarketplaceBrandMaps({
      channel,
      market: DEFAULT_MARKET,
      brand_id: input.brand_id,
      ...fields,
    })
  }
}

/** Our brands with their mapping on the channel, for the Eşleme tab. */
export async function listBrandMaps(
  container: Container,
  channel: MarketplaceChannelName
): Promise<{ id: string; name: string; remote_id: string | null; remote_name: string | null }[]> {
  const [{ data }, maps] = await Promise.all([
    container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "brand",
      fields: ["id", "name"],
      pagination: { take: 1000, order: { name: "ASC" } },
    }),
    marketplaceOf(container).listMarketplaceBrandMaps(
      { channel, market: DEFAULT_MARKET },
      { select: ["brand_id", "remote_id", "remote_name"] }
    ),
  ])
  const byBrand = new Map(maps.map((map) => [map.brand_id, map]))
  return (data as { id: string; name: string }[]).map((brand) => ({
    id: brand.id,
    name: brand.name,
    remote_id: byBrand.get(brand.id)?.remote_id ?? null,
    remote_name: byBrand.get(brand.id)?.remote_name ?? null,
  }))
}

/**
 * A listing's own price rule, buffer or fixed price over its channel's
 * (T-P4, `marketplace_listing.price_override`); null goes back to the
 * channel's. The stock run comes early. 404 when the variant has no listing.
 */
export async function setPriceOverride(
  container: Container,
  channel: MarketplaceChannelName,
  variantId: string,
  override: ListingOverride | null
): Promise<ListingOverride | null> {
  const marketplace = marketplaceOf(container)
  const [row] = await marketplace.listMarketplaceListings(
    { channel, market: DEFAULT_MARKET, variant_id: variantId },
    { select: ["id", "marketplace_prices"], take: 1 }
  )
  if (!row) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.listings_none")
  }
  const stored = override && Object.keys(override).length > 0 ? override : null
  // The marketplace's own pair stays only beside the sale price it came with (walk defect 2)
  const fate = keptFate(row.marketplace_prices, stored?.sale_price ?? null, turkeyDay(new Date()))
  const drop = fate === "expired" || fate === "price_changed"
  await marketplace.updateMarketplaceListings({
    id: row.id,
    price_override: stored,
    ...(drop ? { marketplace_prices: null } : {}),
  })
  if (drop) {
    logger.info({ event: "marketplaces.kept_list_price_dropped", channel, reason: fate, count: 1 })
  }
  await markStockDirty(container)
  return stored
}
