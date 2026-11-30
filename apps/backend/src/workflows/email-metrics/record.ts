import type { MedusaContainer } from "@medusajs/framework/types"
import { sharedRateLimitStore } from "../../api/http/rate-limit"
import { counts, linkable, readMark, slotOf } from "../../lib/email-metrics/token"
import type { MarkKind, MetricToken } from "../../lib/email-metrics/token"
import { errorSummary, logger } from "../../lib/logging"
import { EMAIL_METRICS_MODULE } from "../../modules/email-metrics"
import type EmailMetricsModuleService from "../../modules/email-metrics/service"
import { marketingSettingsOf, trackingConsented } from "./measure"

type Container = Pick<MedusaContainer, "resolve">

/**
 * An open or a click as the backend hears it (docs/27 M5). Counted only
 * while the shop measures; a person-level row only when the mark names
 * its recipient (consent at send time) and both the shop's setting and the
 * recipient's consent still stand. Nothing about the request (address,
 * browser) is kept or logged. Counting never fails the answer: the pixel
 * is still a pixel and the link still leads on. A mark past its expiry
 * counts nothing, and the same message's open (or click) counts once a
 * minute at most: a mark replayed in a loop cannot pump the counters.
 */
async function count(container: Container, kind: MarkKind, token: MetricToken): Promise<void> {
  try {
    if (!counts(token)) {
      return
    }
    const settings = await marketingSettingsOf(container)
    if (!settings.email_measure_enabled || !(await firstWithin(kind, token))) {
      return
    }
    const metrics = container.resolve<EmailMetricsModuleService>(EMAIL_METRICS_MODULE)
    await metrics.countMark(token.key, kind, slotOf(token.nonce))
    if (
      token.person &&
      settings.email_person_tracking &&
      (await trackingConsented(container, token.person))
    ) {
      await metrics.noteEngagement({
        metric_key: token.key,
        recipient_hash: token.person,
        kind,
      })
    }
  } catch (error) {
    logger.warn({ event: "email_metrics.not_counted", kind, err: errorSummary(error) })
  }
}

/** Repeats of a message's mark are not counted again for this long. */
export const REPEAT_WINDOW_MS = 60_000

/** True for the first sighting of this message's open (or click) in the window. */
async function firstWithin(kind: MarkKind, token: MetricToken): Promise<boolean> {
  const { count: seen } = await sharedRateLimitStore().hit(
    `email-metric:seen:${kind}:${token.nonce}`,
    REPEAT_WINDOW_MS
  )
  return seen === 1
}

/** The pixel was loaded: counted when the mark is ours. */
export async function recordOpen(container: Container, raw: unknown): Promise<void> {
  const token = readMark("open", raw)
  if (token) {
    await count(container, "open", token)
  }
}

/**
 * A link was followed: where it leads when the mark was signed for exactly
 * that target (so the redirect goes nowhere the message did not link),
 * counted; null for anything else, which the route refuses.
 */
export async function recordClick(
  container: Container,
  raw: unknown,
  rawUrl: unknown
): Promise<string | null> {
  if (typeof rawUrl !== "string" || !linkable(rawUrl)) {
    return null
  }
  const token = readMark("click", raw, rawUrl)
  if (!token) {
    return null
  }
  await count(container, "click", token)
  return rawUrl
}
