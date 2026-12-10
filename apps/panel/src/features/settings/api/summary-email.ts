import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"
import type { SummaryMode } from "@/features/settings/api/sections"
import { sdk } from "@/lib/sdk"

/** `GET /admin/staff/me/summary-email`: one's own summary e-mail, and when the shop sends it. */
export interface MySummaryEmail {
  summary: {
    /** Whether one gets it now: one's word, else an owner's default. */
    subscribed: boolean
    /** One's own word; null while never said. */
    chosen: boolean | null
    locale: "tr" | "en"
  }
  shop: { mode: SummaryMode; hour: number; weekday: number }
}

export type SummaryKind = "daily" | "weekly"

const KEY = ["summary-email", "me"] as const

export const mySummaryEmailQuery = () =>
  queryOptions({
    queryKey: KEY,
    queryFn: () => sdk.client.fetch<MySummaryEmail>("/admin/staff/me/summary-email"),
    staleTime: 30_000,
  })

/** One's own switch and language; the server acts on the caller alone. */
export function useSaveMySummaryEmail() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: { subscribed?: boolean; locale?: "tr" | "en" }) =>
      sdk.client.fetch<MySummaryEmail>("/admin/staff/me/summary-email", { method: "POST", body }),
    onSuccess: (answer) => {
      client.setQueryData(KEY, answer)
    },
  })
}

/** A sample to one's own address (a few a quarter hour). */
export const useSendSummarySample = () =>
  useMutation({
    mutationFn: (kind: SummaryKind) =>
      sdk.client.fetch<{ sent: boolean }>("/admin/staff/me/summary-email/test", {
        method: "POST",
        body: { kind },
      }),
  })

/** An hour as the settings write it: `08:00`. */
export const hourText = (hour: number): string => `${String(hour).padStart(2, "0")}:00`
