import { keepPreviousData, queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"
import type { QueryClient } from "@tanstack/react-query"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import { listingsKeyOf } from "@/features/marketplaces/listings-api"
import { responseFailure } from "@/lib/errors"
import { sdk } from "@/lib/sdk"
import { apiFetch } from "@/lib/connection"

/**
 * "Pazaryerinden ürün çek" (adr/0092 Ek 2026-12-03, contract v1): a run
 * reads the seller's products on the marketplace and sorts them (nothing
 * is written), the seller decides item by item, then the run makes or
 * links our products. Amounts are kuruş; texts the server sends are keys.
 */

export type ImportRunStatus =
  "queued" | "scanning" | "ready" | "importing" | "done" | "failed" | "cancelled"
export type ImportDecision = "create" | "link" | "skip" | "conflict"
export type ImportAction = "create" | "link" | "skip"
export type ImportItemStatus = "pending" | "done" | "failed" | "skipped"
export type PriceRule = "same" | "percent" | "none"

export interface ImportOptions {
  publish: boolean
  import_stock: boolean
  price_rule: PriceRule
  percent: number | null
  /** Contract change (1): a linked listing keeps its marketplace sale price (default on). */
  keep_marketplace_prices?: boolean
}

export interface ImportRunCounts {
  total: number
  variants: number
  create: number
  link: number
  skip: number
  conflict: number
  selected: number
  unresolved: number
  done: number
  failed: number
  skipped: number
  pending: number
  created_products: number
  linked_products: number
  image_failures: number
  /** Contract change 3: items by the seller's choice, whatever their state. */
  by_action?: { create: number; link: number; skip: number; unresolved: number }
  /** Contract change 4: items whose listings wait for the seller's stock choice. */
  stock_mismatch?: number
}

export interface ImportRun {
  id: string
  channel: MarketplaceChannel
  status: ImportRunStatus
  options: ImportOptions | null
  counts: ImportRunCounts
  scanned_pages: number
  started_at: string | null
  scanned_at: string | null
  import_started_at: string | null
  finished_at: string | null
  cancel_requested: boolean
  last_error: string | null
  created_at: string
  /** Contract change 2 (absent from an older server): what the scan read and could not. */
  include_archived?: boolean
  scanned_rows?: number
  /** Rows of the marketplace's answer that could not be read. */
  skipped_rows?: number
  /** The scan stopped at the variant limit: the catalogue was read in part. */
  truncated?: boolean
}

export interface ImportVariantMatch {
  variant_id: string
  product_id: string
  by: "barcode" | "sku"
}

export interface ImportItemVariant {
  barcode: string | null
  stock_code: string | null
  options: Record<string, string>
  quantity: number
  sale_price: number | null
  list_price: number | null
  vat_rate: number | null
  match: ImportVariantMatch | null
  already_linked: boolean
  /** Contract change 4: our sellable stock when the listing was adopted (`quantity` is the marketplace's). */
  our_quantity?: number | null
}

export type RemoteState =
  "on_sale" | "off_sale" | "pending" | "rejected" | "archived" | "locked" | "unknown"

export interface ImportItem {
  id: string
  run_id: string
  remote_key: string
  title: string
  brand: string | null
  category_path: string | null
  image_url: string | null
  image_count: number
  remote_state: RemoteState
  variant_count: number
  variants: ImportItemVariant[]
  decision: ImportDecision
  reason_code: string
  action: ImportAction | null
  target_product_id: string | null
  status: ImportItemStatus
  product_id: string | null
  error_code: string | null
  warnings: string[]
  attempts: number
  updated_at: string
}

export interface ItemsFilter {
  decision?: ImportDecision | undefined
  status?: ImportItemStatus | undefined
  action?: ImportAction | "unresolved" | undefined
  q?: string | undefined
  /** Contract change 4: items carrying a warning (`stock_mismatch`). */
  warning?: string | undefined
  page: number
}

export const IMPORT_PAGE_SIZE = 50
/** The price rule's percent, as the server takes it. */
export const PERCENT_MIN = -90
export const PERCENT_MAX = 200
/** How often an active run is read again. */
export const POLL_MS = 2500
/** A run started elsewhere (another tab, a colleague) is noticed this often. */
export const IDLE_POLL_MS = 15_000

export const ACTIVE_STATUSES: ReadonlySet<ImportRunStatus> = new Set([
  "queued",
  "scanning",
  "importing",
])
export const isActive = (run: ImportRun | null | undefined): boolean =>
  run ? ACTIVE_STATUSES.has(run.status) : false

export const rootOf = (channel: MarketplaceChannel) => `/admin/marketplaces/${channel}/imports`
export const importsKeyOf = (channel: MarketplaceChannel) =>
  [...listingsKeyOf(channel), "imports"] as const

export const currentRunQuery = (channel: MarketplaceChannel, poll: boolean) =>
  queryOptions({
    queryKey: [...importsKeyOf(channel), "current"],
    queryFn: async () =>
      (await sdk.client.fetch<{ run: ImportRun | null }>(`${rootOf(channel)}/current`)).run,
    // Polls stop while the tab is hidden (React Query's default)
    refetchInterval: (query) =>
      isActive(query.state.data) ? POLL_MS : poll ? IDLE_POLL_MS : false,
  })

export const itemsQuery = (channel: MarketplaceChannel, runId: string, filter: ItemsFilter) =>
  queryOptions({
    queryKey: [...importsKeyOf(channel), runId, "items", filter],
    queryFn: () =>
      sdk.client.fetch<{ items: ImportItem[]; count: number }>(
        `${rootOf(channel)}/${encodeURIComponent(runId)}/items`,
        {
          query: {
            ...(filter.decision ? { decision: filter.decision } : {}),
            ...(filter.status ? { status: filter.status } : {}),
            ...(filter.action ? { action: filter.action } : {}),
            ...(filter.q?.trim() ? { q: filter.q.trim().slice(0, 100) } : {}),
            ...(filter.warning ? { warning: filter.warning } : {}),
            limit: IMPORT_PAGE_SIZE,
            offset: filter.page * IMPORT_PAGE_SIZE,
          },
        }
      ),
    placeholderData: keepPreviousData,
  })

/** How many items a filter holds (one row read): the confirm dialog's counts. */
export const itemCountQuery = (
  channel: MarketplaceChannel,
  runId: string,
  filter: Omit<ItemsFilter, "page" | "q">
) =>
  queryOptions({
    queryKey: [...importsKeyOf(channel), runId, "count", filter],
    queryFn: async () =>
      (
        await sdk.client.fetch<{ count: number }>(
          `${rootOf(channel)}/${encodeURIComponent(runId)}/items`,
          {
            query: {
              ...(filter.decision ? { decision: filter.decision } : {}),
              ...(filter.status ? { status: filter.status } : {}),
              ...(filter.action ? { action: filter.action } : {}),
              limit: 1,
              offset: 0,
            },
          }
        )
      ).count,
  })

/**
 * A POST, not through the SDK: its error keeps only the sentence, and the
 * screens need the key beside it (`code`, adr/0021) to explain a plan
 * limit or a missing account in their own words.
 */
export async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await apiFetch(path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    throw await responseFailure(response)
  }
  return (await response.json()) as T
}

/** The backend's key of a failed call (`marketplaces.import_plan_limit`); null without one. */
export const failureCode = (error: unknown): string | null => {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === "string" ? code : null
}

/** The run as the server now has it, put where every screen reads it. */
export function putRun(client: QueryClient, channel: MarketplaceChannel, run: ImportRun) {
  client.setQueryData([...importsKeyOf(channel), "current"], run)
}

function useRunMutation<T>(
  channel: MarketplaceChannel,
  request: (input: T) => Promise<{ run: ImportRun }>
) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: request,
    onSuccess: ({ run }) => {
      putRun(client, channel, run)
    },
    onSettled: () => client.invalidateQueries({ queryKey: importsKeyOf(channel) }),
  })
}

export const useStartScan = (channel: MarketplaceChannel) =>
  useRunMutation(channel, (input: { include_archived: boolean }) =>
    post<{ run: ImportRun }>(rootOf(channel), input)
  )

export interface StartBody {
  publish: boolean
  import_stock: boolean
  price_rule: PriceRule
  percent?: number
  keep_marketplace_prices: boolean
}

export const useStartImport = (channel: MarketplaceChannel) =>
  useRunMutation(channel, (input: { runId: string; body: StartBody }) =>
    post<{ run: ImportRun }>(
      `${rootOf(channel)}/${encodeURIComponent(input.runId)}/start`,
      input.body
    )
  )

export const useCancelRun = (channel: MarketplaceChannel) =>
  useRunMutation(channel, (runId: string) =>
    post<{ run: ImportRun }>(`${rootOf(channel)}/${encodeURIComponent(runId)}/cancel`, {})
  )

export const useRetryFailed = (channel: MarketplaceChannel) =>
  useRunMutation(channel, (input: { runId: string; ids?: string[] }) =>
    post<{ run: ImportRun }>(
      `${rootOf(channel)}/${encodeURIComponent(input.runId)}/retry`,
      input.ids ? { ids: input.ids } : {}
    )
  )

export interface DecideBody {
  ids: string[]
  action: ImportAction
  target_product_id?: string
}

/** A decision for some items; the run's counts are read again with it. */
export function useDecideItems(channel: MarketplaceChannel, runId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: DecideBody) =>
      post<{ updated: number; items: ImportItem[] }>(
        `${rootOf(channel)}/${encodeURIComponent(runId)}/items`,
        body
      ),
    onSettled: () => client.invalidateQueries({ queryKey: importsKeyOf(channel) }),
  })
}
