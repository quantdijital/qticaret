import { queryOptions } from "@tanstack/react-query"
import { z } from "zod"
import { sdk } from "@/lib/sdk"

/**
 * Marketing e-mail measurement (docs/27 M5) as the backend answers it:
 * numbers only, the distinct opens and clicks estimated. `delivered` is
 * null where bounces are not known by sender (automations); a rate is
 * null with nothing to divide by.
 */

const count = z.number().int().min(0)
const rate = z.number().min(0).max(1).nullable()

export const engagementSchema = z.object({
  sent: count,
  delivered: count.nullable(),
  opened: count,
  clicked: count,
  opens: count,
  clicks: count,
  open_rate: rate,
  click_rate: rate,
  click_to_open: rate,
})
export type Engagement = z.infer<typeof engagementSchema>

const automationMetricsSchema = z.object({
  measuring: z.boolean(),
  person_tracking: z.boolean(),
  /** `YYYY-MM`, newest first. */
  months: z.array(z.string()),
  automations: z.array(z.object({ template: z.string(), engagement: engagementSchema })),
})
export type AutomationMetrics = z.infer<typeof automationMetricsSchema>

/** `GET /admin/messaging/email-metrics`: each automation's last three months. */
export const automationMetricsQuery = () =>
  queryOptions({
    queryKey: ["messaging", "email-metrics"],
    queryFn: async () =>
      automationMetricsSchema.parse(
        (await sdk.client.fetch<{ metrics: unknown }>("/admin/messaging/email-metrics")).metrics
      ),
    staleTime: 60_000,
  })
