import type { CreateNotificationDTO, MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { errorSummary, logger } from "../logging"

/** The event that carries a write's new alerts to their push (adr/0094 §3). */
export const FEED_ALERTS_CREATED = "staff_push.feed_created"

export interface FeedAlertsCreatedEvent {
  /** The notification rows just made; never one written before (its key again). */
  ids: string[]
}

/** One alert for the bell: what each writer gives (the channel, recipient and template are the feed's). */
export type FeedAlert = Omit<CreateNotificationDTO, "to" | "channel" | "template">

const toRow = (alert: FeedAlert): CreateNotificationDTO => ({
  to: "",
  channel: "feed",
  template: "admin-ui",
  ...alert,
})

const idsOf = (created: unknown): string[] =>
  (Array.isArray(created) ? created : [created]).flatMap((row: unknown) => {
    const id = (row as { id?: unknown } | null | undefined)?.id
    return typeof id === "string" ? [id] : []
  })

/**
 * The one way to ring the panel's bell (adr/0020, adr/0094 §3): writes the
 * alerts to Medusa's `feed` channel, then hands the rows just made to the
 * push (`FEED_ALERTS_CREATED`). Medusa returns only the rows it made: an
 * alert whose `idempotency_key` was written before makes none and so rings
 * no second push. A failure to write throws as before; a failure to hand on
 * is logged, never the writer's (the bell is written, the push is a copy).
 * A unit test keeps every other file off `channel: "feed"`.
 */
export async function createFeedAlerts(
  container: Pick<MedusaContainer, "resolve">,
  alerts: FeedAlert | FeedAlert[]
): Promise<void> {
  const notifications = container.resolve(Modules.NOTIFICATION)
  const created: unknown = Array.isArray(alerts)
    ? alerts.length > 0
      ? await notifications.createNotifications(alerts.map(toRow))
      : []
    : await notifications.createNotifications(toRow(alerts))
  const ids = idsOf(created)
  if (ids.length === 0) {
    return
  }
  try {
    const event: FeedAlertsCreatedEvent = { ids }
    await container.resolve(Modules.EVENT_BUS).emit({ name: FEED_ALERTS_CREATED, data: event })
  } catch (error) {
    logger.warn({ event: "staff_push.handoff_failed", count: ids.length, err: errorSummary(error) })
  }
}
