import { z } from "zod"

/** The dashboard's periods; the URL keeps the choice (`/?period=7d`). */
export const PERIODS = ["today", "7d", "30d", "90d"] as const
export type PeriodKey = (typeof PERIODS)[number]
export const DEFAULT_PERIOD: PeriodKey = "30d"

/** The dashboard's period while none is chosen: today on a phone (adr/0094 §8), else 30 days. */
export const defaultPeriodFor = (phone: boolean): PeriodKey => (phone ? "today" : DEFAULT_PERIOD)

export const dashboardSearchSchema = z.object({
  period: z.enum(PERIODS).optional().catch(undefined),
})
