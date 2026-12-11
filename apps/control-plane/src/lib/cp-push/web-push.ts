import { errorSummary } from "@qticaret/server-kit"
import webpush from "web-push"
import type { PushSubscription } from "web-push"
import { pushServiceOf } from "./endpoint"
import type { VapidDetails } from "./vapid"

/**
 * Web push to a platform staff member's browser (adr/0094 Ek 2026-12-11),
 * through `web-push` (VAPID, RFC 8291 encryption); the shop's
 * apps/backend/src/lib/clients/web-push.ts, with the control plane's
 * logger. One try, a short timeout: a push lost leaves the panel's page as
 * it was; repeated failures drop the device (workflows/cp-push). A log line
 * names the push service and the status, never the subscription's address
 * or keys.
 */

/** `sent`; `gone`: the service says the subscription is no more (404, 410); `failed`: anything else. */
export type PushOutcome = "sent" | "gone" | "failed"

export type PushWarn = (line: string) => void

const TIMEOUT_MS = 10_000
// A platform alert a day old is stale: a phone back online need not get it
const TTL_SECONDS = 24 * 60 * 60
const GONE = new Set([404, 410])

const statusOf = (error: unknown): number | null => {
  const status = (error as { statusCode?: unknown } | null)?.statusCode
  return typeof status === "number" ? status : null
}

export async function sendWebPush(
  subscription: PushSubscription,
  payload: string,
  vapid: VapidDetails,
  warn: PushWarn
): Promise<PushOutcome> {
  try {
    await webpush.sendNotification(subscription, payload, {
      vapidDetails: vapid,
      TTL: TTL_SECONDS,
      timeout: TIMEOUT_MS,
      // Platform alerts are few and each one matters: delivered at once
      urgency: "high",
    })
    return "sent"
  } catch (error) {
    const status = statusOf(error)
    if (status !== null && GONE.has(status)) {
      return "gone"
    }
    warn(
      `cp.push_send_failed ${JSON.stringify({
        service: pushServiceOf(subscription.endpoint),
        status,
        // The library's message only: its error carries the address and the service's body
        err: status === null ? errorSummary(error) : undefined,
      })}`
    )
    return "failed"
  }
}
