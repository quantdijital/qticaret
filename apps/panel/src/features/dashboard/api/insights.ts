import { queryOptions } from "@tanstack/react-query"
import { sdk } from "@/lib/sdk"

export type InsightSeverity = "good" | "info" | "warn"

export type InsightFact = number | string | null | readonly string[]

/** One thing that changed or stands out this week, found by a rule on the server. */
export interface Insight {
  key: string
  severity: InsightSeverity
  facts: Readonly<Record<string, InsightFact>>
  question_key: string
}

/** `GET /admin/dashboard/insights`: at most six, warnings first; no model call. */
export interface DashboardInsights {
  insights: Insight[]
  generated_at: string
}

export const insightsQuery = () =>
  queryOptions({
    queryKey: ["dashboard", "insights"],
    queryFn: () => sdk.client.fetch<DashboardInsights>("/admin/dashboard/insights"),
    // The server reads them once a quarter hour; a failure leaves the card out, never retried
    staleTime: 5 * 60_000,
    retry: false,
  })
