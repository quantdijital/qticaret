import type { MedusaContainer } from "@medusajs/framework/types"
import { recipientsOf, suppressionOf } from "@qticaret/server-kit"
import type { ResendEvent } from "@qticaret/server-kit"
import {
  RESEND_REPORT_MAX_RECIPIENTS,
  RESEND_REPORT_PATH,
  RESEND_REPORT_PURPOSE,
  RESEND_REPORT_VERSION,
} from "@qticaret/types/control-plane"
import type { ResendReportDocument } from "@qticaret/types/control-plane"
import { pushPolicy, pushTargetProblem } from "../fleet/push-target"
import type { PushPolicy } from "../fleet/push-target"
import { signWithActiveKey } from "../vault/signing"

type Container = Pick<MedusaContainer, "resolve">

export type Fetch = (url: string, init: RequestInit) => Promise<Response>

const FORWARD_TIMEOUT_MS = 5_000

export type ReportContent = Pick<
  ResendReportDocument,
  "event_type" | "reason" | "detail" | "recipients"
>

/**
 * What of a report travels to its shop (adr/0036 Ek 2026-12-11): only a
 * report that lists addresses (a hard bounce, a complaint), with those
 * addresses (at most 50, each something like one); null for any other
 * (a delivery, an open, a soft bounce), which no shop needs to hear of.
 */
export function reportContent(event: ResendEvent): ReportContent | null {
  const suppression = suppressionOf(event)
  const recipients = recipientsOf(event)
    .filter((address) => address.length >= 3 && address.length <= 320 && address.includes("@"))
    .slice(0, RESEND_REPORT_MAX_RECIPIENTS)
  if (!suppression || recipients.length === 0 || !/^[a-z0-9_.]{1,64}$/.test(event.type)) {
    return null
  }
  return {
    event_type: event.type,
    reason: suppression.reason,
    detail: suppression.detail?.slice(0, 40) ?? null,
    recipients,
  }
}

/** The signed document's body: the content, for this shop, this event, now. */
export const reportDocument = (
  content: ReportContent,
  input: { tenantId: string; eventId: string; now: Date }
): ResendReportDocument => ({
  version: RESEND_REPORT_VERSION,
  tenant_id: input.tenantId,
  event_id: input.eventId,
  ...content,
  issued_at: Math.floor(input.now.getTime() / 1000),
})

/**
 * How a hand-on went. `delivered`: the shop took it (200: applied, or
 * already had it). `refused`: the shop answered no (a bad signature to
 * it, another shop, unmanaged, the address not allowed): Resend trying
 * again would get the same. `failed`: no answer, a 5xx, a 429 or 408, or
 * nothing to sign with: worth trying again (Resend's own retries).
 */
export type ForwardOutcome =
  | { outcome: "delivered" }
  | { outcome: "refused"; error: string }
  | { outcome: "failed"; error: string }

function outcomeOf(status: number): ForwardOutcome {
  if (status === 200) {
    return { outcome: "delivered" }
  }
  const retry = status >= 500 || status === 429 || status === 408
  const error = `http_${String(status)}`
  return retry ? { outcome: "failed", error } : { outcome: "refused", error }
}

/**
 * Signs the document with the control plane's active key and pushes it to
 * the shop's internal address (`POST /hooks/control-plane/resend-report`),
 * under the plan push's rules (push-target.ts: the platform's own network
 * only, a base URL, no redirect followed, five seconds at most, the
 * answer's body never read). Nothing is thrown.
 */
export async function forwardResendReport(
  container: Container,
  target: { apiBaseUrl: string },
  document: ResendReportDocument,
  options: { fetch?: Fetch; policy?: PushPolicy } = {}
): Promise<ForwardOutcome> {
  const problem = pushTargetProblem(target.apiBaseUrl, options.policy ?? pushPolicy())
  if (problem !== null) {
    return { outcome: "refused", error: problem }
  }
  let signature
  try {
    signature = await signWithActiveKey(container, RESEND_REPORT_PURPOSE, document)
  } catch {
    return { outcome: "failed", error: "signing_failed" }
  }
  try {
    const response = await (options.fetch ?? fetch)(
      new URL(RESEND_REPORT_PATH, target.apiBaseUrl).toString(),
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ document, ...signature }),
        redirect: "manual",
        signal: AbortSignal.timeout(FORWARD_TIMEOUT_MS),
      }
    )
    await response.body?.cancel().catch(() => undefined)
    return outcomeOf(response.status)
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError"
    return { outcome: "failed", error: timedOut ? "timeout" : "unreachable" }
  }
}
