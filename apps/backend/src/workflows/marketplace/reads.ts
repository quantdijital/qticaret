import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { mappingIssues, mappingState, searchWords } from "../../lib/marketplaces/mapping"
import type { AttributeMap, MappingState } from "../../lib/marketplaces/mapping"
import type { CategoryAttribute } from "../../lib/marketplaces/trendyol"
import type { CachedCategory } from "../../modules/marketplace/service"
import { cacheTrendyolAttributesWorkflow, marketplaceOf } from "./catalog"

type Container = Pick<MedusaContainer, "resolve">

/**
 * What the panel's Trendyol page reads (docs/entegrasyonlar/pazaryeri.md
 * §10): the catalogue's state, the cached categories, a leaf's attributes
 * and our categories' mappings with what each still misses.
 */

export interface TrendyolOverview {
  catalog_refreshed_at: Date | null
  catalog_error: string | null
  leaf_categories: number
  mappings: number
}

export async function readTrendyolOverview(container: Container): Promise<TrendyolOverview> {
  const marketplace = marketplaceOf(container)
  const [state, [, leaves], [, mappings]] = await Promise.all([
    marketplace.channelState("trendyol"),
    marketplace.listAndCountMarketplaceCategories(
      { channel: "trendyol", leaf: true },
      { take: 1, select: ["id"] }
    ),
    marketplace.listAndCountMarketplaceCategoryMaps(
      { channel: "trendyol" },
      { take: 1, select: ["id"] }
    ),
  ])
  return { ...state, leaf_categories: leaves, mappings }
}

export interface CategoryHit {
  remote_id: number
  name: string
  path: string
  leaf: boolean
}

const hitOf = (row: CachedCategory): CategoryHit => ({
  remote_id: row.remote_id,
  name: row.name,
  path: row.path,
  leaf: row.leaf,
})

export async function searchTrendyolCategories(
  container: Container,
  input: { q?: string | undefined; limit: number; leaf_only: boolean }
): Promise<CategoryHit[]> {
  const rows = await marketplaceOf(container).searchCategories(
    "trendyol",
    searchWords(input.q ?? ""),
    { leafOnly: input.leaf_only, limit: input.limit }
  )
  return rows.map(hitOf)
}

/** A leaf's attributes: the cached list, or read from Trendyol the first time (then cached). */
export async function readTrendyolAttributes(
  container: Container,
  remoteId: number
): Promise<{ category: CategoryHit; attributes: CategoryAttribute[] } | null> {
  const category = (
    await marketplaceOf(container).categoriesByRemoteId("trendyol", [remoteId])
  ).get(remoteId)
  if (!category) {
    return null
  }
  if (category.attributes) {
    return { category: hitOf(category), attributes: category.attributes }
  }
  const { result } = await cacheTrendyolAttributesWorkflow(container as MedusaContainer).run({
    input: { remote_id: remoteId },
  })
  return { category: hitOf(category), attributes: result }
}

export interface MappingView {
  category_id: string
  category_name: string | null
  remote_category_id: number
  /** Null when Trendyol no longer has the category: the mapping must be made again. */
  remote_category: CategoryHit | null
  attribute_map: AttributeMap
  brand_remote_id: number | null
  state: MappingState | "category_gone"
  /** Required attributes not bound yet. */
  missing: number[]
}

export async function readTrendyolMappings(container: Container): Promise<MappingView[]> {
  const marketplace = marketplaceOf(container)
  const maps = await marketplace.listMaps("trendyol")
  if (maps.length === 0) {
    return []
  }
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const [remote, { data: ours }] = await Promise.all([
    marketplace.categoriesByRemoteId(
      "trendyol",
      maps.map((map) => map.remote_category_id)
    ),
    query.graph({
      entity: "product_category",
      fields: ["id", "name"],
      filters: { id: maps.map((map) => map.category_id) },
    }),
  ])
  const names = new Map((ours as { id: string; name: string }[]).map((row) => [row.id, row.name]))
  return maps.map((map) => {
    const category = remote.get(map.remote_category_id) ?? null
    const attributes = category?.attributes ?? null
    return {
      category_id: map.category_id,
      category_name: names.get(map.category_id) ?? null,
      remote_category_id: map.remote_category_id,
      remote_category: category ? hitOf(category) : null,
      attribute_map: map.attribute_map,
      brand_remote_id: map.brand_remote_id,
      state: category ? mappingState(attributes, map.attribute_map) : "category_gone",
      missing: attributes ? mappingIssues(attributes, map.attribute_map).missing : [],
    }
  })
}
