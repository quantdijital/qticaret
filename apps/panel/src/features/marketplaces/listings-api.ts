import { keepPreviousData, queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"
import { sdk } from "@/lib/sdk"
import type { ProductEconomics } from "./components/net-cell"
import type { MarketplaceChannel } from "./channels"

/**
 * A channel's listings (T-P3, docs/entegrasyonlar/pazaryeri-standardi.md
 * §3): its state and last syncs, our products with their listing state,
 * the open issues, the brand map and the listing settings. Sending,
 * matching and retrying are background jobs (202 with the job's id).
 */

const rootOf = (channel: MarketplaceChannel) => `/admin/marketplaces/${channel}`
export const listingsKeyOf = (channel: MarketplaceChannel) =>
  ["marketplaces", channel, "listings"] as const

export const LISTING_STATUSES = [
  "draft",
  "pending_batch",
  "pending_approval",
  "active",
  "rejected",
  "needs_document",
  "error",
  "paused",
  "delisted",
] as const
export type ListingStatus = (typeof LISTING_STATUSES)[number]

export interface SyncStatus {
  kind: string
  last_started_at: string | null
  last_success_at: string | null
  last_failure_at: string | null
  last_error: string | null
  /** Minutes since the last success; null when none yet. */
  age_minutes: number | null
  stalled: boolean
}

export interface ChannelStatus {
  /** `active`, `paused`, `suspended_auth`… */
  state: string
  bound: "here" | "elsewhere" | "none"
  syncs: SyncStatus[]
  open_issues: number
}

export interface ProductListingState {
  product_id: string
  statuses: Partial<Record<ListingStatus, number>>
  /** Drafts the import adopted that wait for the stock choice (absent from an older server). */
  stock_waiting?: number
  /** Our content changed since it was sent ("değişiklik var → gönder"). */
  dirty: boolean
  /** The marketplace's title differs from ours ("pazaryerinde farklı"). */
  remote_differs: boolean
  remote_category_override: string | null
  last_issue: string | null
}

export interface MarketplaceProductRow {
  id: string
  title: string
  thumbnail: string | null
  status: string
  variant_count: number
  listing: ProductListingState | null
  /** Net after commission and a loss flag (T-P9); null where nothing is known. */
  economics?: ProductEconomics | null
}

export interface MarketplaceIssue {
  id: string
  subject_type: "listing" | "order" | "package" | "account" | "job" | "question" | "import"
  subject_id: string
  code: string
  trigger_type: string
  remote_code: string | null
  /** The marketplace's own sentence, as it came; null for a read-only member. */
  text: string | null
  field: string | null
  transient: boolean
  attempts: number
  first_seen_at: string
  last_seen_at: string
  resolved_at: string | null
  /** A listing's product, for "Düzelt" (absent from an older server). */
  product_id?: string | null
}

export interface BrandMap {
  id: string
  name: string
  remote_id: string | null
  remote_name: string | null
}

export const VAT_RATES = [0, 1, 10, 20] as const

export interface ListingSettings {
  vat_rate: number
  cargo_company_id: string | null
  /** T-P4: the price rule and the stock buffer (absent from an older server). */
  price_percent?: number
  /** Kuruş. */
  price_fixed?: number
  price_rounding?: "none" | "whole" | "x90" | "x99"
  stock_buffer?: number
}

export const statusQuery = (channel: MarketplaceChannel) =>
  queryOptions({
    queryKey: [...listingsKeyOf(channel), "status"],
    queryFn: async () =>
      (await sdk.client.fetch<{ status: ChannelStatus }>(`${rootOf(channel)}/status`)).status,
    refetchInterval: 60_000,
  })

export interface ProductsFilter {
  q: string
  listed: "all" | "listed" | "unlisted"
  page: number
}

export const PRODUCTS_PAGE_SIZE = 20

export const productsQuery = (channel: MarketplaceChannel, filter: ProductsFilter) =>
  queryOptions({
    queryKey: [...listingsKeyOf(channel), "products", filter],
    queryFn: () =>
      sdk.client.fetch<{ products: MarketplaceProductRow[]; count: number }>(
        `${rootOf(channel)}/products`,
        {
          query: {
            ...(filter.q.trim() ? { q: filter.q.trim() } : {}),
            ...(filter.listed === "all" ? {} : { listed: String(filter.listed === "listed") }),
            limit: PRODUCTS_PAGE_SIZE,
            offset: filter.page * PRODUCTS_PAGE_SIZE,
          },
        }
      ),
    placeholderData: keepPreviousData,
  })

export interface IssuesFilter {
  status: "open" | "resolved" | "all"
  trigger: string | null
  subject: MarketplaceIssue["subject_type"] | null
  /** From 0. */
  page: number
}

export const ISSUES_PAGE_SIZE = 50

/** Narrowed on the server: the state, the kind (`trigger`) and the subject. */
export const issuesQuery = (channel: MarketplaceChannel, filter: IssuesFilter) =>
  queryOptions({
    queryKey: [...listingsKeyOf(channel), "issues", filter],
    queryFn: () =>
      sdk.client.fetch<{ issues: MarketplaceIssue[]; count: number }>(`${rootOf(channel)}/issues`, {
        query: {
          status: filter.status,
          ...(filter.trigger ? { trigger: filter.trigger } : {}),
          ...(filter.subject ? { subject_type: filter.subject } : {}),
          limit: ISSUES_PAGE_SIZE,
          offset: filter.page * ISSUES_PAGE_SIZE,
        },
      }),
    placeholderData: keepPreviousData,
  })

export const brandsQuery = (channel: MarketplaceChannel) =>
  queryOptions({
    queryKey: [...listingsKeyOf(channel), "brands"],
    queryFn: async () =>
      (await sdk.client.fetch<{ brands: BrandMap[] }>(`${rootOf(channel)}/brands`)).brands,
  })

export const listingSettingsQuery = (channel: MarketplaceChannel) =>
  queryOptions({
    queryKey: [...listingsKeyOf(channel), "settings"],
    queryFn: async () =>
      (await sdk.client.fetch<{ settings: ListingSettings }>(`${rootOf(channel)}/listing-settings`))
        .settings,
  })

/** The marketplace's brands by name (at least two letters); none where the channel keeps no list. */
export const searchRemoteBrands = async (
  channel: MarketplaceChannel,
  q: string
): Promise<{ id: string; name: string }[]> =>
  q.trim().length < 2
    ? []
    : (
        await sdk.client.fetch<{ brands: { id: string; name: string }[] }>(
          `${rootOf(channel)}/remote-brands`,
          { query: { q: q.trim() } }
        )
      ).brands

interface JobStarted {
  job_id: string
}

function useListingsMutation<T>(
  channel: MarketplaceChannel,
  request: (body: T) => Promise<JobStarted>
) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: request,
    onSettled: () => client.invalidateQueries({ queryKey: listingsKeyOf(channel) }),
  })
}

/** "Gönder": the products' variants sent; `force` sends unchanged content too. */
export const usePushListings = (channel: MarketplaceChannel) =>
  useListingsMutation(channel, (body: { product_ids: string[]; force?: boolean }) =>
    sdk.client.fetch<JobStarted>(`${rootOf(channel)}/listings`, {
      method: "POST",
      body: { product_ids: body.product_ids, force: body.force ?? false },
    })
  )

/** "Mevcut ilanları eşle": the marketplace's listings matched to ours by barcode. */
export const useMatchListings = (channel: MarketplaceChannel) =>
  useListingsMutation<undefined>(channel, () =>
    sdk.client.fetch<JobStarted>(`${rootOf(channel)}/listings/match`, { method: "POST", body: {} })
  )

/** "Tekrar dene": listing issues sent again, one or many. */
export const useRetryIssues = (channel: MarketplaceChannel) =>
  useListingsMutation(channel, (ids: string[]) =>
    sdk.client.fetch<JobStarted>(`${rootOf(channel)}/issues/retry`, {
      method: "POST",
      body: { ids },
    })
  )

export function useSaveBrandMap(channel: MarketplaceChannel) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: {
      brandId: string
      remote_id: string | null
      remote_name: string | null
    }) =>
      sdk.client.fetch(`${rootOf(channel)}/brands/${encodeURIComponent(input.brandId)}`, {
        method: "POST",
        body: { remote_id: input.remote_id, remote_name: input.remote_name },
      }),
    onSettled: () => client.invalidateQueries({ queryKey: listingsKeyOf(channel) }),
  })
}

export function useSaveListingSettings(channel: MarketplaceChannel) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: Partial<ListingSettings>) =>
      sdk.client.fetch<{ settings: ListingSettings }>(`${rootOf(channel)}/listing-settings`, {
        method: "POST",
        body,
      }),
    onSettled: () => client.invalidateQueries({ queryKey: listingsKeyOf(channel) }),
  })
}
