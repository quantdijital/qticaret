import type { MedusaContainer } from "@medusajs/framework/types"
import { engagementOf, recentMonths } from "../../lib/email-metrics/estimate"
import type { Engagement } from "../../lib/email-metrics/estimate"
import { EMAIL_METRICS_MODULE } from "../../modules/email-metrics"
import type EmailMetricsModuleService from "../../modules/email-metrics/service"
import type { MetricRow } from "../../modules/email-metrics/service"
import { marketingSettingsOf } from "./measure"

type Container = Pick<MedusaContainer, "resolve">

/** How far back the automations' rates reach: this month and the two before. */
export const AUTOMATION_MONTHS = 3

/**
 * A campaign's opens and clicks (docs/27 M5), numbers only; null when none
 * of its messages was measured (an SMS, measurement off, sent before it).
 * `bounces` are the campaign report's own, so "delivered" agrees with it.
 */
export async function campaignEngagement(
  container: Container,
  campaign: { id: string; channel: string },
  bounces: number
): Promise<Engagement | null> {
  if (campaign.channel !== "email") {
    return null
  }
  const rows = await container
    .resolve<EmailMetricsModuleService>(EMAIL_METRICS_MODULE)
    .metricsOf([`campaign:${campaign.id}`])
  return rows.length > 0 && rows.some((row) => row.sent > 0) ? engagementOf(rows, bounces) : null
}

export interface AutomationEngagement {
  /** The message template the automation sends (`cart.reminder`, …). */
  template: string
  engagement: Engagement
}

/** The automations' rows grouped by template, each template's months summed. */
export function byTemplate(rows: readonly MetricRow[]): AutomationEngagement[] {
  const groups = new Map<string, MetricRow[]>()
  for (const row of rows) {
    groups.set(row.ref, [...(groups.get(row.ref) ?? []), row])
  }
  return [...groups.entries()]
    .map(([template, group]) => ({ template, engagement: engagementOf(group, null) }))
    .filter((entry) => entry.engagement.sent > 0)
    .sort((a, b) => a.template.localeCompare(b.template))
}

/**
 * GET /admin/messaging/email-metrics: each automation's opens and clicks
 * over the last months, and whether the shop measures at all. Bounces,
 * complaints and unsubscribes are not known by automation (they arrive by
 * address, and an automation keeps no list), so "delivered" is absent.
 */
export async function automationEngagement(container: Container, now = new Date()) {
  const settings = await marketingSettingsOf(container)
  const months = recentMonths(now, AUTOMATION_MONTHS)
  const rows = await container
    .resolve<EmailMetricsModuleService>(EMAIL_METRICS_MODULE)
    .automationMetrics(months)
  return {
    measuring: settings.email_measure_enabled,
    person_tracking: settings.email_person_tracking,
    months,
    automations: byTemplate(rows),
  }
}
