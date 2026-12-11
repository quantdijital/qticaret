import { parseResendEvent, verifySvixSignature } from "@qticaret/server-kit"
import type { ResendEvent } from "@qticaret/server-kit"
import type { ResendReportDocument } from "@qticaret/types/control-plane"
import { createSeenMessages } from "../email-relay/sns-cache"
import type { SeenMessages } from "../email-relay/sns-cache"
import { reportContent, reportDocument } from "./forward"
import type { ForwardOutcome } from "./forward"
import type { ReportTenant } from "./target"

/**
 * Event ids handed on (or settled as going nowhere) within a day: Resend's
 * retries and a replayed report inside the signature's five minutes are
 * answered 200 and not handed on again. In-process and bounded; the shop
 * handles each id once besides (its `webhook_events`), so a second
 * process's miss costs one more push.
 */
export const resendDeliveries = createSeenMessages({ ttlMs: 24 * 60 * 60 * 1000 })

export interface ResendHookInput {
  /** `RESEND_WEBHOOK_SECRET`; undefined: the hook is off (404). */
  secret: string | undefined
  id: string
  timestamp: string
  signature: string
  /** The exact bytes Resend signed. */
  body: string
  now: Date
}

export interface ResendHookDeps {
  tenantOf: (event: ResendEvent) => Promise<ReportTenant>
  forward: (
    target: { apiBaseUrl: string },
    document: ResendReportDocument
  ) => Promise<ForwardOutcome>
  seen?: SeenMessages
  /** A log line's event and fields: codes and shop ids, never an address. */
  log: (level: "info" | "warn", event: string, fields: Record<string, string>) => void
}

export interface ResendHookAnswer {
  status: 200 | 400 | 401 | 404 | 503
  message?: string
}

/**
 * The control plane's `POST /hooks/resend` (adr/0036 Ek 2026-12-11), the
 * shared Resend account's one webhook. Nothing is read before Svix's
 * signature over the exact bytes passes (five minutes either side). A
 * report that lists addresses (a hard bounce, a complaint) is handed to
 * the shop its send was tagged with (`target.ts`), signed with the control
 * plane's key (`forward.ts`); any other is acknowledged and dropped,
 * nothing looked up.
 *
 * 200 once handed on, and for a report that reaches no shop or that the
 * shop refuses (no tag, an unknown or closed shop, a bad target): Resend
 * trying again would change nothing, so it is logged with its code. 503
 * when the shop could not be reached or failed (a 5xx, a timeout, nothing
 * to sign with): Resend tries again later, as the shop's own hook had it
 * try (it threw); the id is not remembered then.
 */
export async function handleResendHook(
  input: ResendHookInput,
  deps: ResendHookDeps
): Promise<ResendHookAnswer> {
  const seen = deps.seen ?? resendDeliveries
  if (!input.secret) {
    return { status: 404, message: "errors.not_found" }
  }
  const signed = verifySvixSignature({
    secret: input.secret,
    id: input.id,
    timestamp: input.timestamp,
    signature: input.signature,
    body: input.body,
    now: input.now,
  })
  if (!signed) {
    deps.log("warn", "cp.resend_report_refused", { reason: "signature" })
    return { status: 401, message: "errors.refused" }
  }
  const event = parseResendEvent(input.body)
  if (!event) {
    return { status: 400, message: "errors.invalid_request" }
  }
  if (seen.seen(input.id, input.now)) {
    return { status: 200 }
  }
  const content = reportContent(event)
  if (!content) {
    seen.remember(input.id, input.now)
    return { status: 200 }
  }
  const target = await deps.tenantOf(event)
  if (!target.ok) {
    deps.log("warn", "cp.resend_report_unrouted", {
      reason: target.reason,
      type: content.event_type,
    })
    seen.remember(input.id, input.now)
    return { status: 200 }
  }
  const document = reportDocument(content, {
    tenantId: target.tenantId,
    eventId: input.id,
    now: input.now,
  })
  const forwarded = await deps.forward(target, document)
  const fields = { tenant_id: target.tenantId, type: content.event_type }
  if (forwarded.outcome === "failed") {
    deps.log("warn", "cp.resend_report_failed", { ...fields, err: forwarded.error })
    return { status: 503, message: "errors.unavailable" }
  }
  seen.remember(input.id, input.now)
  if (forwarded.outcome === "refused") {
    deps.log("warn", "cp.resend_report_refused", { ...fields, err: forwarded.error })
  } else {
    deps.log("info", "cp.resend_report_forwarded", fields)
  }
  return { status: 200 }
}
