import { RESEND_TAGS, resendTagOf } from "@qticaret/server-kit"
import type { ResendEvent } from "@qticaret/server-kit"

/**
 * Resend's delivery reports (adr/0036). The signature (Svix) and the
 * report's reading are shared with the control plane (server-kit
 * `signing/svix.ts`, `email/resend-report.ts`); what is the shop's alone
 * stays here. Since adr/0036 Ek 2026-12-11 the account's one webhook is
 * the control plane's, which hands the shop its own reports
 * (`/hooks/control-plane/resend-report`); the shop's own `/hooks/resend`
 * stays for a shop with its own `RESEND_WEBHOOK_SECRET`.
 */

export {
  SVIX_TOLERANCE_SECONDS as RESEND_TOLERANCE_SECONDS,
  recipientsOf,
  resendEvent,
  suppressionOf,
  verifySvixSignature as verifyResendSignature,
} from "@qticaret/server-kit"
export type { ResendEvent } from "@qticaret/server-kit"

/**
 * Whether the report is about this shop's own send: Resend reports every
 * send of the account to each webhook, and another shop's bounce is not
 * this shop's to act on (nor its customers' addresses to list).
 */
export const isOwnReport = (event: ResendEvent, tenant: string): boolean =>
  resendTagOf(event, RESEND_TAGS.tenant) === tenant
