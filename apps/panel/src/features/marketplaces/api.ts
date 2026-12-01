import { useEffect, useRef } from "react"
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"
import { sdk } from "@/lib/sdk"

/**
 * A marketplace page's reads and writes (adr/0092, P2), per channel: the
 * cached category tree, a leaf's attributes and our categories' mappings.
 * The routes answer 404 while the package lacks the channel's flag
 * (`marketplaces.trendyol`), and `marketplaces.not_supported` for a
 * channel with no catalogue yet.
 */

export type MarketplaceChannel = "trendyol" | "n11"

/** Each channel's package flag. */
export const CHANNEL_FLAGS: Record<MarketplaceChannel, string> = {
  trendyol: "marketplaces.trendyol",
  n11: "marketplaces.n11",
}

const rootOf = (channel: MarketplaceChannel) => `/admin/marketplaces/${channel}`
const keyOf = (channel: MarketplaceChannel) => ["marketplaces", channel] as const

export interface MarketplaceOverview {
  catalog_refreshed_at: string | null
  /** The client's word for the last refresh's failure (`auth`, `rate_limited`); null when it worked. */
  catalog_error: string | null
  leaf_categories: number
  mappings: number
  /** A refresh is queued or running (a background job): read again until it ends. */
  refresh_running: boolean
}

export interface MarketplaceCategory {
  remote_id: string
  name: string
  path: string
  leaf: boolean
}

export interface MarketplaceAttribute {
  id: string
  name: string
  required: boolean
  allow_custom: boolean
  varianter: boolean
  slicer: boolean
  values: { id: string; name: string }[]
}

/** Where a marketplace attribute's value comes from; its kind said outright (backend mapping.ts). */
export type AttributeBinding =
  | { kind: "attribute"; attribute_key: string; values: Record<string, string> }
  | { kind: "option"; option_title: string; values: Record<string, string> }
  | { kind: "fixed"; value_id?: string; custom_value?: string }

export type AttributeMap = Record<string, AttributeBinding>

export type MappingState = "complete" | "incomplete" | "attributes_unknown" | "category_gone"

export interface MarketplaceMapping {
  category_id: string
  category_name: string | null
  remote_category_id: string
  remote_category: MarketplaceCategory | null
  attribute_map: AttributeMap
  state: MappingState
  missing: string[]
}

export interface MappingSave {
  remote_category_id: string
  attribute_map: AttributeMap
}

export const overviewQuery = (channel: MarketplaceChannel) =>
  queryOptions({
    queryKey: [...keyOf(channel), "overview"],
    queryFn: async () =>
      (await sdk.client.fetch<{ overview: MarketplaceOverview }>(rootOf(channel))).overview,
    // A refresh runs in the background: read again until it ends
    refetchInterval: (query) => (query.state.data?.refresh_running ? 3000 : false),
  })

export const mappingsQuery = (channel: MarketplaceChannel) =>
  queryOptions({
    queryKey: [...keyOf(channel), "mappings"],
    queryFn: async () =>
      (await sdk.client.fetch<{ mappings: MarketplaceMapping[] }>(`${rootOf(channel)}/mappings`))
        .mappings,
  })

interface AttributesAnswer {
  category: MarketplaceCategory
  attributes: MarketplaceAttribute[] | null
}

/**
 * A leaf's attributes: the cached list, or, never read yet, asked of the
 * marketplace with a write (`POST`, the owner's and admin's, rate
 * limited); the read itself asks only the cache.
 */
export const attributesQuery = (channel: MarketplaceChannel, remoteId: string | null) =>
  queryOptions({
    queryKey: [...keyOf(channel), "attributes", remoteId],
    enabled: remoteId !== null,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<MarketplaceAttribute[]> => {
      const path = `${rootOf(channel)}/categories/${encodeURIComponent(remoteId ?? "")}/attributes`
      const cached = await sdk.client.fetch<AttributesAnswer>(path)
      if (cached.attributes) {
        return cached.attributes
      }
      const read = await sdk.client.fetch<AttributesAnswer>(path, { method: "POST", body: {} })
      return read.attributes ?? []
    },
  })

/** Leaf categories whose path holds every word typed. */
export const searchCategories = async (
  channel: MarketplaceChannel,
  q: string
): Promise<MarketplaceCategory[]> =>
  (
    await sdk.client.fetch<{ categories: MarketplaceCategory[] }>(`${rootOf(channel)}/categories`, {
      query: { q, limit: 30 },
    })
  ).categories

export function useRefreshCatalog(channel: MarketplaceChannel) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () =>
      sdk.client.fetch<{ overview: MarketplaceOverview }>(`${rootOf(channel)}/catalog/refresh`, {
        method: "POST",
        body: {},
      }),
    onSettled: () => client.invalidateQueries({ queryKey: keyOf(channel) }),
  })
}

/** When a background refresh ends, the mappings and attributes are read again too. */
export function useAfterRefresh(channel: MarketplaceChannel, running: boolean) {
  const client = useQueryClient()
  const was = useRef(running)
  useEffect(() => {
    if (was.current && !running) {
      void client.invalidateQueries({ queryKey: keyOf(channel) })
    }
    was.current = running
  }, [client, channel, running])
}

export function useSaveMapping(channel: MarketplaceChannel) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ categoryId, body }: { categoryId: string; body: MappingSave }) =>
      sdk.client.fetch<{ mapping: MarketplaceMapping | null }>(
        `${rootOf(channel)}/mappings/${encodeURIComponent(categoryId)}`,
        { method: "POST", body }
      ),
    onSettled: () => client.invalidateQueries({ queryKey: keyOf(channel) }),
  })
}

export function useRemoveMapping(channel: MarketplaceChannel) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (categoryId: string) =>
      sdk.client.fetch<{ id: string; deleted: boolean }>(
        `${rootOf(channel)}/mappings/${encodeURIComponent(categoryId)}`,
        { method: "DELETE" }
      ),
    onSettled: () => client.invalidateQueries({ queryKey: keyOf(channel) }),
  })
}
