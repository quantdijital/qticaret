import webpush from "web-push"
import type { PushSubscription } from "web-push"
import { errorSummary, logger } from "../logging"
import { pushServiceOf } from "../staff-push/endpoint"
import type { VapidDetails } from "../staff-push/vapid"

/**
 * Web push to a staff member's browser (adr/0094 §6), through the
 * `web-push` package (VAPID, RFC 8291 encryption). One try, a short
 * timeout: a push lost is a bell alert still there; repeated failures
 * drop the device (workflows/staff-push). A log line names the push
 * service and the status, never the subscription's address or keys.
 */

/** `sent`; `gone`: the service says the subscription is no more (404, 410); `failed`: anything else. */
export type PushOutcome = "sent" | "gone" | "failed"

const TIMEOUT_MS = 10_000
// An alert a day old is in the bell; a phone back online need not get it
const TTL_SECONDS = 24 * 60 * 60
const GONE = new Set([404, 410])

const statusOf = (error: unknown): number | null => {
  const status = (error as { statusCode?: unknown } | null)?.statusCode
  return typeof status === "number" ? status : null
}

export async function sendWebPush(
  subscription: PushSubscription,
  payload: string,
  vapid: VapidDetails
): Promise<PushOutcome> {
  try {
    await webpush.sendNotification(subscription, payload, {
      vapidDetails: vapid,
      TTL: TTL_SECONDS,
      timeout: TIMEOUT_MS,
    })
    return "sent"
  } catch (error) {
    const status = statusOf(error)
    if (status !== null && GONE.has(status)) {
      return "gone"
    }
    logger.warn({
      event: "staff_push.send_failed",
      service: pushServiceOf(subscription.endpoint),
      status,
      // The library's message only: its error carries the address and the service's body
      err: status === null ? errorSummary(error) : undefined,
    })
    return "failed"
  }
}
