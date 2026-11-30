import type { MedusaContainer } from "@medusajs/framework/types"
import { logger } from "../lib/logging"
import { pruneEngagements } from "../workflows/email-metrics/customer-data"

/**
 * docs/27 M5: person-level e-mail opens and clicks go 90 days after their
 * first event, the distinct-estimate slots after a year; the counters stay.
 */
export default async function emailMetricsRetention(container: MedusaContainer) {
  const removed = await pruneEngagements(container)
  if (removed.engagements > 0 || removed.marks > 0) {
    logger.info({ event: "email_metrics.pruned", ...removed })
  }
}

export const config = {
  name: "email-metrics-retention",
  schedule: "50 3 * * *",
}
