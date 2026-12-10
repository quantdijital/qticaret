import { keepPreviousData, queryOptions } from "@tanstack/react-query"
import { z } from "zod"
import { AI_TASK_CREDITS } from "@qticaret/types/control-plane"
import { AI_KEY } from "@/features/ai/api/ai"
import { sdk } from "@/lib/sdk"

/**
 * "Yapay zekâ kullanımı" (`GET /admin/ai/usage/report`, owner and admin):
 * a period's AI calls and credits in all, by task, by staff member, by
 * funding path and by Turkey day. Calls and credits only, and the own
 * key's tokens: the service's cost never reaches the shop.
 */

export const AI_USAGE_PRESETS = ["this_month", "last_month", "last_7_days"] as const
export type AiUsagePreset = (typeof AI_USAGE_PRESETS)[number]

/** A preset, or a range of Turkey days (both in). */
export type AiUsageRange =
  { period: AiUsagePreset } | { period: "custom"; from: string; to: string }

const count = z.number().int().min(0)

const funding = z.object({
  calls: count,
  credits: count,
  input_tokens: count,
  output_tokens: count,
})

export const aiUsageReportSchema = z.object({
  period: z.string(),
  from: z.string(),
  to: z.string(),
  totals: z.object({
    calls: count,
    succeeded: count,
    refused: count,
    failed: count,
    credits: count,
  }),
  funding: z.object({ platform_credit: funding, own_key: funding }),
  tasks: z.array(
    z.object({
      id: z.string(),
      calls: count,
      succeeded: count,
      refused: count,
      failed: count,
      credits: count,
      own_key_calls: count,
      input_tokens: count,
      output_tokens: count,
      images: count,
    })
  ),
  requesters: z.array(
    z.object({
      id: z.string().nullable(),
      kind: z.enum(["staff", "storefront", "system"]),
      name: z.string().nullable(),
      calls: count,
      credits: count,
    })
  ),
  days: z.array(z.object({ day: z.string(), calls: count, credits: count })),
})
export type AiUsageReport = z.infer<typeof aiUsageReportSchema>
export type AiUsageTask = AiUsageReport["tasks"][number]
export type AiUsageRequester = AiUsageReport["requesters"][number]

export const aiUsageReportQuery = (range: AiUsageRange) =>
  queryOptions({
    queryKey: [...AI_KEY, "usage-report", range],
    queryFn: async () =>
      aiUsageReportSchema.parse(await sdk.client.fetch("/admin/ai/usage/report", { query: range })),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  })

/**
 * What each task costs on the platform's credits: the gateway's own table
 * when the wallet sent it, else the shared table (`AI_TASK_CREDITS`); the
 * panel never writes a price of its own.
 */
export function creditTableOf(wallet: Record<string, number> | undefined): [string, number][] {
  const table: Record<string, number> = { ...AI_TASK_CREDITS, ...wallet }
  return Object.entries(table).sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))
}

/** The 1st of the month twelve months back: how far a range may reach (the server's rule too). */
export function earliestUsageDay(today: string): string {
  const year = Number(today.slice(0, 4))
  const month = Number(today.slice(5, 7)) - 1 - 12
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10)
}

/** The tasks that spent the most credits, at most three, those that spent none left out. */
export const topCreditTasks = (report: AiUsageReport): AiUsageTask[] =>
  report.tasks.filter((task) => task.credits > 0).slice(0, 3)
