import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { errorSummary, logger } from "../lib/logging"
import { FEED_ALERTS_CREATED } from "../lib/notifications/feed-alerts"
import type { FeedAlertsCreatedEvent } from "../lib/notifications/feed-alerts"
import { sendFeedPushWorkflow } from "../workflows/staff-push/send-feed-push"

/**
 * The bell's new alerts go to the team's phones too (adr/0094 §3): the
 * second channel of every alert `createFeedAlerts` writes. A failure is
 * logged, never retried: the alert is in the bell.
 */
export default async function staffPushFeed({
  event: { data },
  container,
}: SubscriberArgs<FeedAlertsCreatedEvent>) {
  const ids = Array.isArray(data.ids) ? data.ids.filter((id) => typeof id === "string") : []
  if (ids.length === 0) {
    return
  }
  try {
    await sendFeedPushWorkflow(container).run({ input: { ids } })
  } catch (error) {
    logger.warn({ event: "staff_push.feed_failed", count: ids.length, err: errorSummary(error) })
  }
}

export const config: SubscriberConfig = { event: FEED_ALERTS_CREATED }
