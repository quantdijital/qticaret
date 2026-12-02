import { queryOptions } from "@tanstack/react-query"
import type { TenantStatus } from "@qticaret/types/control-plane"
import { api } from "@/lib/api"

/**
 * The fleet's runs (GET /admin/cp/operations; owner, operator: who reads a
 * shop's runs): under way, failed this week, and a daily tally of the
 * last two weeks. The top bar's indicator, the overview and the shops
 * list read it; it is asked again often while something runs.
 */
export interface OperationRow {
  run_id: string
  kind: string
  status: "running" | "succeeded" | "failed"
  tenant: { id: string; name: string | null; slug: string | null; status: TenantStatus | null }
  started_at: string
  finished_at: string | null
  error_code: string | null
  /** Who asked, as a name; null for the system. */
  requested_by: string | null
  /** The step it is on (under way) or failed at. */
  step: {
    name: string
    position: number
    started_at: string | null
    error_code: string | null
  } | null
  steps: { total: number; done: number }
  /** Under way but silent past the control plane's limit: its process may have stopped. */
  silent: boolean
}

export interface Operations {
  running: OperationRow[]
  failed: OperationRow[]
  counts: { running: number; failed_7d: number }
  days: { day: string; succeeded: number; failed: number }[]
}

/** While a run goes, every five seconds; otherwise every half minute. */
export const operationsQuery = (enabled = true) =>
  queryOptions({
    queryKey: ["operations"] as const,
    queryFn: () => api<Operations>("/admin/cp/operations"),
    enabled,
    refetchInterval: (query) => ((query.state.data?.counts.running ?? 0) > 0 ? 5_000 : 30_000),
    refetchIntervalInBackground: false,
    staleTime: 4_000,
  })
