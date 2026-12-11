import type { MedusaContainer } from "@medusajs/framework/types"
import type { ResendSuppression } from "@qticaret/server-kit"
import { logger } from "../../logging"
import { MESSAGING_MODULE } from "../../../modules/messaging"
import type MessagingModuleService from "../../../modules/messaging/service"
import { WEBHOOK_EVENTS_MODULE } from "../../../modules/webhook-events"
import type WebhookEventsModuleService from "../../../modules/webhook-events/service"

export interface ResendReportInput {
  /** Resend's (Svix's) event id: handled once. */
  eventId: string
  eventType: string
  /** Null: recorded, nothing listed (a delivery, a soft bounce). */
  suppression: ResendSuppression | null
  recipients: readonly string[]
}

export type ResendReportOutcome = "applied" | "duplicate"

/**
 * One of this shop's Resend reports, as the shop acts on it (F9.6,
 * adr/0036): handled once by its event id (`webhook_events`, provider
 * `resend`, whichever way it came: the shop's own `/hooks/resend` or the
 * control plane's push, adr/0036 Ek 2026-12-11); a hard bounce or a
 * complaint puts its addresses on the suppression list, so nothing goes
 * to them again. A failure marks the event failed and throws (the sender
 * tries again). Logs name the type, never an address (KVKK).
 */
export async function applyResendReport(
  scope: Pick<MedusaContainer, "resolve">,
  input: ResendReportInput
): Promise<ResendReportOutcome> {
  const events = scope.resolve<WebhookEventsModuleService>(WEBHOOK_EVENTS_MODULE)
  const claim = await events.claim("resend", input.eventId, { type: input.eventType })
  if (claim.state === "done" || claim.state === "busy") {
    return "duplicate"
  }
  try {
    if (input.suppression) {
      const messaging = scope.resolve<MessagingModuleService>(MESSAGING_MODULE)
      for (const to of input.recipients) {
        if (messaging.recipientOf("email", to)) {
          await messaging.suppress({
            channel: "email",
            address: to,
            source: "resend",
            ...input.suppression,
          })
        }
      }
    }
    await events.markProcessed(claim.id, {
      type: input.eventType,
      suppressed: input.suppression !== null,
    })
  } catch (error) {
    await events.markFailed(claim.id, "processing_failed")
    logger.warn({ event: "resend.report_failed", type: input.eventType })
    throw error
  }
  return "applied"
}
