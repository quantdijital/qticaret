import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { createProductCategoriesWorkflow } from "@medusajs/medusa/core-flows"
import { DEFAULT_MARKET } from "../../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../../lib/marketplaces/types"
import { BRANDS_MODULE } from "../../../modules/brands"
import type BrandsModuleService from "../../../modules/brands/service"
import { saveBrandWorkflow } from "../../brands/workflows"
import { freeHandle, wantedHandle } from "../../migration/categories"
import { isMatchable } from "../../migration/demo-category"
import type { CategoryRecord } from "../../migration/demo-category"
import { marketplaceOf } from "../listings-context"

type Container = Pick<MedusaContainer, "resolve">

/**
 * An imported product's brand and category here (adr/0092 Ek 2026-12-03
 * §4), found or made as the move from an old site makes them (by name, any
 * case; a category by its path, under a live parent of the shop's own),
 * and the channel's map written the other way round where it has none:
 * the product goes back to the marketplace without the shop mapping it
 * again. A category already mapped from the remote one is used as it is.
 * Read once a run (`Taxonomy`), the lists being short.
 */

const nameKey = (name: string) => name.trim().toLocaleLowerCase("tr-TR")

/** The mark on a category the import made (`metadata`). */
const IMPORT_MARK = "marketplace_import"

/**
 * A category the import may file a product under: a live one of the shop's
 * own, or one an import made switched off (made again it would be twice).
 */
const importMatchable = (row: KnownCategory): boolean =>
  isMatchable(row) || (row.metadata?.[IMPORT_MARK] === true && row.metadata["demo"] !== true)
const NAME_MAX = 200

interface KnownCategory extends CategoryRecord {
  parent_category_id: string | null
  name: string
}

export interface Taxonomy {
  channel: MarketplaceChannelName
  /**
   * Whether a category made here is live: only when the products come
   * published (review D3: a draft's category is not an empty live page).
   */
  liveCategories: boolean
  brands: Map<string, { id: string; handle: string }> | null
  brandMaps: Set<string> | null
  categories: KnownCategory[] | null
  /** Remote category id → our category, from the channel's maps. */
  mapped: Map<string, string> | null
  /** Our categories with a map on the channel (a category maps to one remote one). */
  mappedOurs: Set<string> | null
}

export const newTaxonomy = (channel: MarketplaceChannelName, liveCategories = false): Taxonomy => ({
  channel,
  liveCategories,
  brands: null,
  brandMaps: null,
  categories: null,
  mapped: null,
  mappedOurs: null,
})

export interface Found {
  id: string
  handle: string
  created: boolean
}

/** The brand by name, made when the shop has none; the channel's brand map written where missing. */
export async function brandFor(
  container: Container,
  taxonomy: Taxonomy,
  remote: { id: string | null; name: string } | null
): Promise<Found | null> {
  const name = remote?.name.trim().slice(0, NAME_MAX) ?? ""
  if (name === "") {
    return null
  }
  const marketplace = marketplaceOf(container)
  if (!taxonomy.brands || !taxonomy.brandMaps) {
    const rows = await container
      .resolve<BrandsModuleService>(BRANDS_MODULE)
      .listBrands({}, { select: ["id", "name", "handle"], take: null })
    taxonomy.brands = new Map(
      rows.map((row) => [nameKey(row.name), { id: row.id, handle: row.handle }])
    )
    const maps = await marketplace.listMarketplaceBrandMaps(
      { channel: taxonomy.channel, market: DEFAULT_MARKET },
      { select: ["brand_id"], take: null }
    )
    taxonomy.brandMaps = new Set(maps.map((row) => row.brand_id))
  }
  let found: Found | undefined
  const known = taxonomy.brands.get(nameKey(name))
  if (known) {
    found = { ...known, created: false }
  } else {
    const { result } = await saveBrandWorkflow(container as MedusaContainer).run({
      input: { values: { name, is_active: true } },
    })
    found = { id: result.id, handle: result.handle, created: true }
    taxonomy.brands.set(nameKey(name), { id: result.id, handle: result.handle })
  }
  if (!taxonomy.brandMaps.has(found.id)) {
    await marketplace.createMarketplaceBrandMaps({
      channel: taxonomy.channel,
      market: DEFAULT_MARKET,
      brand_id: found.id,
      remote_id: remote?.id ?? null,
      remote_name: name,
    })
    taxonomy.brandMaps.add(found.id)
  }
  return found
}

async function loadCategories(container: Container, taxonomy: Taxonomy) {
  const rows = (await container.resolve(Modules.PRODUCT).listProductCategories(
    {},
    {
      select: ["id", "handle", "parent_category_id", "name", "is_active", "metadata"],
      take: null,
    }
  )) as KnownCategory[]
  const maps = await marketplaceOf(container).listMarketplaceCategoryMaps(
    { channel: taxonomy.channel, market: DEFAULT_MARKET },
    { select: ["category_id", "remote_category_id"], take: null }
  )
  taxonomy.categories = rows
  taxonomy.mapped = new Map(maps.map((row) => [row.remote_category_id, row.category_id]))
  taxonomy.mappedOurs = new Set(maps.map((row) => row.category_id))
  return rows
}

/** The path's categories, each found under its parent or made; the leaf. */
async function categoryByPath(
  container: Container,
  rows: KnownCategory[],
  path: readonly string[],
  live: boolean
): Promise<Found | null> {
  let parent: string | null = null
  let leaf: Found | null = null
  for (const segment of path) {
    const name = segment.trim().slice(0, NAME_MAX)
    if (name === "") {
      return leaf
    }
    const known = rows.find(
      (row) =>
        importMatchable(row) &&
        row.parent_category_id === parent &&
        nameKey(row.name) === nameKey(name)
    )
    if (known) {
      leaf = { id: known.id, handle: known.handle, created: false }
    } else {
      const handle = freeHandle(
        wantedHandle(undefined, name),
        new Set(rows.map((row) => row.handle))
      )
      const { result } = await createProductCategoriesWorkflow(container as MedusaContainer).run({
        input: {
          product_categories: [
            {
              name,
              handle,
              is_active: live,
              metadata: { [IMPORT_MARK]: true },
              ...(parent ? { parent_category_id: parent } : {}),
            },
          ],
        },
      })
      const made = result[0]
      if (!made) {
        return leaf
      }
      rows.push({
        id: made.id,
        handle: made.handle,
        parent_category_id: parent,
        name,
        is_active: live,
        metadata: { [IMPORT_MARK]: true },
      })
      leaf = { id: made.id, handle: made.handle, created: true }
    }
    parent = leaf.id
  }
  return leaf
}

/**
 * Our category for the remote one: the one mapped from it, else found or
 * made by its path (the cached tree's, else its own name); the map written
 * where our category has none on the channel.
 */
export async function categoryFor(
  container: Container,
  taxonomy: Taxonomy,
  remote: { id: string | null; name: string | null; path?: string | null } | null
): Promise<Found | null> {
  if (!remote) {
    return null
  }
  const rows = taxonomy.categories ?? (await loadCategories(container, taxonomy))
  const mapped = remote.id ? taxonomy.mapped?.get(remote.id) : undefined
  const byMap = mapped ? rows.find((row) => row.id === mapped) : undefined
  if (byMap) {
    return { id: byMap.id, handle: byMap.handle, created: false }
  }
  const path = (remote.path ?? remote.name ?? "")
    .split(">")
    .map((segment) => segment.trim())
    .filter((segment) => segment !== "")
    .slice(0, 6)
  if (path.length === 0) {
    return null
  }
  const leaf = await categoryByPath(container, rows, path, taxonomy.liveCategories)
  if (leaf && remote.id && !taxonomy.mappedOurs?.has(leaf.id)) {
    await marketplaceOf(container).createMarketplaceCategoryMaps({
      channel: taxonomy.channel,
      market: DEFAULT_MARKET,
      category_id: leaf.id,
      remote_category_id: remote.id,
      attribute_map: {},
    })
    taxonomy.mapped?.set(remote.id, leaf.id)
    taxonomy.mappedOurs?.add(leaf.id)
  }
  return leaf
}
