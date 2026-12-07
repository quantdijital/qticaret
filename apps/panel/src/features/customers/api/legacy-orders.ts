import { keepPreviousData, queryOptions } from "@tanstack/react-query"
import type {
  AdminLegacyOrderArchiveResponse,
  AdminLegacyOrderIdsResponse,
  AdminLegacyOrderListResponse,
  AdminLegacyOrderResponse,
} from "@qticaret/types"
import { sdk } from "@/lib/sdk"

/** One page of a customer's old-platform orders (the route takes 1–50). */
export const LEGACY_PAGE_SIZE = 10

const KEY = ["legacy-orders"] as const

/**
 * A customer's orders from the shop's previous platform, newest first
 * (adr/0042 §4): a read-only archive, never orders of this shop. Each
 * read is audited on the server.
 */
export const legacyOrdersQuery = (customerId: string, page: number) =>
  queryOptions({
    queryKey: [...KEY, customerId, "list", page],
    queryFn: () =>
      sdk.client.fetch<AdminLegacyOrderListResponse>(
        `/admin/customers/${encodeURIComponent(customerId)}/legacy-orders`,
        { query: { limit: LEGACY_PAGE_SIZE, offset: page * LEGACY_PAGE_SIZE } }
      ),
    placeholderData: keepPreviousData,
  })

/** One page of the whole archive (Siparişler > Önceki platform). */
export const LEGACY_ARCHIVE_PAGE_SIZE = 20

/**
 * Every order from the previous platform, every customer's and the
 * guests', newest first; `q` finds an order's number, a customer's name or
 * e-mail. Audited on the server.
 */
export const legacyArchiveQuery = (q: string, page: number) =>
  queryOptions({
    queryKey: [...KEY, "archive", "list", q, page],
    queryFn: () =>
      sdk.client.fetch<AdminLegacyOrderArchiveResponse>("/admin/legacy-orders", {
        query: {
          limit: LEGACY_ARCHIVE_PAGE_SIZE,
          offset: page * LEGACY_ARCHIVE_PAGE_SIZE,
          ...(q.trim() === "" ? {} : { q: q.trim() }),
        },
      }),
    placeholderData: keepPreviousData,
  })

/**
 * How many orders the archive holds, nobody named (`fields=id`, not
 * recorded as a read): whether the Orders page draws its tab.
 */
export const legacyArchiveCountQuery = () =>
  queryOptions({
    queryKey: [...KEY, "archive", "count"],
    queryFn: () =>
      sdk.client
        .fetch<AdminLegacyOrderIdsResponse>("/admin/legacy-orders", {
          query: { fields: "id", limit: 1 },
        })
        .then((body) => body.count),
    // An archive fills once, when a shop moves in: no need to ask again soon
    staleTime: 5 * 60_000,
  })

/**
 * One old order whole, for its window: through its customer's page when
 * one is named, else by its id alone (the Orders page's archive).
 */
export const legacyOrderQuery = (customerId: string | null, orderId: string) =>
  queryOptions({
    queryKey: [...KEY, customerId ?? "archive", "detail", orderId],
    queryFn: () =>
      sdk.client
        .fetch<AdminLegacyOrderResponse>(
          customerId === null
            ? `/admin/legacy-orders/${encodeURIComponent(orderId)}`
            : `/admin/customers/${encodeURIComponent(customerId)}/legacy-orders/${encodeURIComponent(orderId)}`
        )
        .then((body) => body.legacy_order),
  })
