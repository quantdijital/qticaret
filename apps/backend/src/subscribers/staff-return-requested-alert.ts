import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { errorSummary, logger } from "../lib/logging"
import { RETURN_REQUEST_CREATED } from "../workflows/returns/events"
import type { ReturnRequestEvent } from "../workflows/returns/events"
import { alertRequestedReturn } from "../workflows/returns/requested-alert"

/**
 * A shopper's return or exchange request rings the panel's bell, and so
 * the team's phones (adr/0094 §7). A failure is logged; the request is on
 * the returns list all the same.
 */
export default async function staffReturnRequestedAlert({
  event: { data },
  container,
}: SubscriberArgs<ReturnRequestEvent>) {
  try {
    await alertRequestedReturn(container, data)
  } catch (error) {
    logger.warn({ event: "returns.requested_alert_failed", err: errorSummary(error) })
  }
}

export const config: SubscriberConfig = { event: RETURN_REQUEST_CREATED }
