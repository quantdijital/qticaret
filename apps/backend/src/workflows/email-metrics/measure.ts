import type { MedusaContainer } from "@medusajs/framework/types"
import { parseEnv } from "../../lib/env"
import { metricKeyOf } from "../../lib/email-metrics/estimate"
import { measureHtml } from "../../lib/email-metrics/rewrite"
import { clickUrl, expiryOf, newNonce, openUrl } from "../../lib/email-metrics/token"
import { errorSummary, logger } from "../../lib/logging"
import type { EmailContent } from "../../lib/messaging/templates"
import { EMAIL_METRICS_MODULE } from "../../modules/email-metrics"
import type EmailMetricsModuleService from "../../modules/email-metrics/service"
import type { MetricTarget } from "../../modules/email-metrics/service"
import { MESSAGING_MODULE } from "../../modules/messaging"
import type MessagingModuleService from "../../modules/messaging/service"
import { PLATFORM_SETTINGS_MODULE } from "../../modules/platform-settings"
import type { MarketingSettings } from "../../modules/platform-settings/sections"
import type PlatformSettingsModuleService from "../../modules/platform-settings/service"

type Container = Pick<MedusaContainer, "resolve">

/**
 * A marketing e-mail made measurable at send time (docs/27 M5), from
 * deliver() alone: an open pixel and its links through the redirect,
 * counted on its campaign or its automation's month. Person-level marks
 * only when the shop turned that on and the recipient consented
 * (`email_tracking`); otherwise the marks name no one. Measurement never
 * stops a send: anything failing here sends the message as it was.
 */

export interface MeasureInput {
  template: string
  /** deliver()'s key: a campaign's id for `marketing.campaign`. */
  key: string | undefined
  /** The recipient's keyed e-mail hash. */
  recipientHash: string
  /** The way out, never rewritten (body and header). */
  keep: readonly (string | null)[]
}

export interface Measured {
  content: EmailContent
  /** Counts the message as sent; call once it went. Never throws. */
  sent: () => Promise<void>
}

export const marketingSettingsOf = async (container: Container): Promise<MarketingSettings> =>
  (await container
    .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    .getSection("marketing")) as unknown as MarketingSettings

/** Whether the recipient's consent to person-level measurement stands now. */
export async function trackingConsented(
  container: Container,
  recipientHash: string
): Promise<boolean> {
  const [row] = await container
    .resolve<MessagingModuleService>(MESSAGING_MODULE)
    .listMessageConsents(
      { channel: "email_tracking", recipient_hash: recipientHash, status: "granted" },
      { select: ["id"], take: 1 }
    )
  return row !== undefined
}

export function targetOf(key: string): MetricTarget {
  if (key.startsWith("campaign:")) {
    return { key, source: "campaign", ref: key.slice("campaign:".length), period: null }
  }
  // `template:<name>:<YYYY-MM>`
  const rest = key.slice("template:".length)
  const cut = rest.lastIndexOf(":")
  return { key, source: "automation", ref: rest.slice(0, cut), period: rest.slice(cut + 1) }
}

export async function measureEmail(
  container: Container,
  content: EmailContent,
  input: MeasureInput,
  now = new Date()
): Promise<Measured | null> {
  try {
    const backend = parseEnv().BACKEND_URL
    if (!backend) {
      return null
    }
    const settings = await marketingSettingsOf(container)
    if (!settings.email_measure_enabled) {
      return null
    }
    const key = metricKeyOf(input.template, input.key, now)
    const person =
      settings.email_person_tracking && (await trackingConsented(container, input.recipientHash))
        ? input.recipientHash
        : null
    const token = { key, nonce: newNonce(), person, exp: expiryOf() }
    const html = measureHtml(content.html, {
      open: openUrl(backend, token),
      click: (url) => clickUrl(backend, token, url),
      keep: input.keep,
    })
    const metrics = container.resolve<EmailMetricsModuleService>(EMAIL_METRICS_MODULE)
    return {
      content: { ...content, html },
      sent: async () => {
        try {
          await metrics.countSent(targetOf(key))
        } catch (error) {
          logger.warn({ event: "email_metrics.sent_not_counted", err: errorSummary(error) })
        }
      },
    }
  } catch (error) {
    logger.warn({ event: "email_metrics.not_measured", err: errorSummary(error) })
    return null
  }
}
