import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"
import { sdk } from "@/lib/sdk"

/**
 * The Trendyol page's reads and writes (adr/0092, P2): the cached
 * category tree, a leaf's attributes and our categories' mappings. The
 * routes answer 404 while the package has no `marketplaces.trendyol`.
 */

export const TRENDYOL_FLAG = "marketplaces.trendyol"
const ROOT = "/admin/marketplaces/trendyol"
const KEY = ["marketplaces", "trendyol"] as const

export interface TrendyolOverview {
  catalog_refreshed_at: string | null
  /** The client's word for the last refresh's failure (`auth`, `rate_limited`); null when it worked. */
  catalog_error: string | null
  leaf_categories: number
  mappings: number
}

export interface TrendyolCategory {
  remote_id: number
  name: string
  path: string
  leaf: boolean
}

export interface TrendyolAttribute {
  id: number
  name: string
  required: boolean
  allow_custom: boolean
  varianter: boolean
  slicer: boolean
  values: { id: number; name: string }[]
}

export type AttributeBinding =
  | { kind: "attribute"; attribute_key: string; values: Record<string, number> }
  | { kind: "fixed"; value_id?: number; custom_value?: string }

export type AttributeMap = Record<string, AttributeBinding>

export type MappingState = "complete" | "incomplete" | "attributes_unknown" | "category_gone"

export interface TrendyolMapping {
  category_id: string
  category_name: string | null
  remote_category_id: number
  remote_category: TrendyolCategory | null
  attribute_map: AttributeMap
  brand_remote_id: number | null
  state: MappingState
  missing: number[]
}

export interface MappingSave {
  remote_category_id: number
  attribute_map: AttributeMap
}

export const trendyolOverviewQuery = () =>
  queryOptions({
    queryKey: [...KEY, "overview"],
    queryFn: async () => (await sdk.client.fetch<{ trendyol: TrendyolOverview }>(ROOT)).trendyol,
  })

export const trendyolMappingsQuery = () =>
  queryOptions({
    queryKey: [...KEY, "mappings"],
    queryFn: async () =>
      (await sdk.client.fetch<{ mappings: TrendyolMapping[] }>(`${ROOT}/mappings`)).mappings,
  })

/** A leaf's attributes; the server reads them from Trendyol the first time. */
export const trendyolAttributesQuery = (remoteId: number | null) =>
  queryOptions({
    queryKey: [...KEY, "attributes", remoteId],
    enabled: remoteId !== null,
    staleTime: 5 * 60 * 1000,
    queryFn: async () =>
      (
        await sdk.client.fetch<{ category: TrendyolCategory; attributes: TrendyolAttribute[] }>(
          `${ROOT}/categories/${String(remoteId)}/attributes`
        )
      ).attributes,
  })

/** Leaf categories whose path holds every word typed. */
export const searchTrendyolCategories = async (q: string): Promise<TrendyolCategory[]> =>
  (
    await sdk.client.fetch<{ categories: TrendyolCategory[] }>(`${ROOT}/categories`, {
      query: { q, limit: 30 },
    })
  ).categories

export function useRefreshCatalog() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () =>
      sdk.client.fetch<{ trendyol: TrendyolOverview }>(`${ROOT}/catalog/refresh`, {
        method: "POST",
        body: {},
      }),
    onSettled: () => client.invalidateQueries({ queryKey: KEY }),
  })
}

export function useSaveMapping() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ categoryId, body }: { categoryId: string; body: MappingSave }) =>
      sdk.client.fetch<{ mapping: TrendyolMapping | null }>(
        `${ROOT}/mappings/${encodeURIComponent(categoryId)}`,
        { method: "POST", body }
      ),
    onSettled: () => client.invalidateQueries({ queryKey: KEY }),
  })
}

export function useRemoveMapping() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (categoryId: string) =>
      sdk.client.fetch<{ id: string; deleted: boolean }>(
        `${ROOT}/mappings/${encodeURIComponent(categoryId)}`,
        { method: "DELETE" }
      ),
    onSettled: () => client.invalidateQueries({ queryKey: KEY }),
  })
}
