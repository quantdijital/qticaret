import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ValidationError } from "../../lib/errors"
import type { ListingSettings } from "../../lib/marketplaces/listing-settings"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName, RemoteId } from "../../lib/marketplaces/types"
import { listingSettings, marketplaceOf } from "./listings-context"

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
    { select: ["id", "status", "content_dirty_at"] }
  )
  const updates = rows
    .filter((row) => (change === "deleted" ? row.status !== "paused" : !row.content_dirty_at))
    .map((row) =>
      change === "deleted"
        ? { id: row.id, status: "paused" as const }
        : { id: row.id, content_dirty_at: now }
    )
  if (updates.length > 0) {
    await marketplace.updateMarketplaceListings(updates)
  }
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

/** The channel's listing settings saved whole. */
export async function saveListingSettings(
  container: Container,
  channel: MarketplaceChannelName,
  settings: ListingSettings
): Promise<ListingSettings> {
  const marketplace = marketplaceOf(container)
  const [row] = await marketplace.listMarketplaceChannels(
    { channel, market: DEFAULT_MARKET },
    { select: ["id"], take: 1 }
  )
  if (row) {
    await marketplace.updateMarketplaceChannels({ id: row.id, listing_settings: settings })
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
