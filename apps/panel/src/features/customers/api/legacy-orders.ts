import { keepPreviousData, queryOptions } from "@tanstack/react-query"
import type { AdminLegacyOrderListResponse, AdminLegacyOrderResponse } from "@qticaret/types"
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

/** One old order whole, for its window. */
export const legacyOrderQuery = (customerId: string, orderId: string) =>
  queryOptions({
    queryKey: [...KEY, customerId, "detail", orderId],
    queryFn: () =>
      sdk.client
        .fetch<AdminLegacyOrderResponse>(
          `/admin/customers/${encodeURIComponent(customerId)}/legacy-orders/${encodeURIComponent(orderId)}`
        )
        .then((body) => body.legacy_order),
  })
