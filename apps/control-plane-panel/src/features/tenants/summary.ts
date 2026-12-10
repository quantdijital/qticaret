import { queryOptions } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { tenantPath } from "./api"

/**
 * What the shop's page opens with that no other read answers (stage two,
 * `GET /admin/cp/tenants/:id/summary`, every role): its open support
 * requests in counts, and its last support access into its panel.
 */
export interface ShopSummary {
  support: { open: number; waiting: number; unread: number; oldest_waiting_at: string | null }
  support_access: {
    at: string
    by: string | null
    minutes: number | null
    expires_at: string | null
  } | null
}

export const shopSummaryKey = (id: string) => ["tenants", "summary", id] as const

/** Read again each minute while the page is in view (the support counts move). */
export const shopSummaryQuery = (id: string) =>
  queryOptions({
    queryKey: shopSummaryKey(id),
    queryFn: () => api<ShopSummary>(tenantPath(id, "/summary")),
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  })
