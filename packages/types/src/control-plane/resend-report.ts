import { z } from "zod"
import { ed25519SignatureSchema, keyIdSchema, tenantIdSchema } from "./signature"

/**
 * A Resend delivery report handed to its shop (adr/0036 Ek 2026-12-11):
 * every shop sends through one shared Resend account, whose one webhook
 * is the control plane's (`POST /hooks/resend`). The control plane checks
 * Resend's signature, finds the shop the send was tagged with and pushes
 * it this document, signed with its active key (server-kit
 * `signDocument`, purpose `resend_report`), to the shop's internal
 * `POST /hooks/control-plane/resend-report`. Only a report that puts
 * addresses on the shop's suppression list travels (a hard bounce, a
 * complaint). The shop checks the signature, its own id and the time,
 * then suppresses once per Resend event id. Every object is strict.
 */

/** The signature's purpose: no other document passes as a report, nor the other way. */
export const RESEND_REPORT_PURPOSE = "resend_report"

/** The document's format; a shop refuses a version it does not know. */
export const RESEND_REPORT_VERSION = 1

/** The shop's route the control plane pushes it to. */
export const RESEND_REPORT_PATH = "/hooks/control-plane/resend-report"

/** The clock difference either side the shop allows on `issued_at`. */
export const RESEND_REPORT_MAX_SKEW_SECONDS = 5 * 60

/** At most this many recipients (Resend's own cap on a send's `to`). */
export const RESEND_REPORT_MAX_RECIPIENTS = 50

/** The pushed body's bound (the shop's body parser holds it; 413 past it). */
export const RESEND_REPORT_MAX_BYTES = 32 * 1024

const unixSeconds = z.int().min(1_600_000_000).max(10_000_000_000)

export const resendReportDocumentSchema = z.strictObject({
  version: z.literal(RESEND_REPORT_VERSION),
  tenant_id: tenantIdSchema,
  /** Resend's (Svix's) event id: the shop handles each once. */
  event_id: z.string().regex(/^[\w-]{1,128}$/, "must be an event id"),
  /** Resend's event type (`email.bounced`, `email.complained`), for the shop's record. */
  event_type: z.string().regex(/^[a-z0-9_.]{1,64}$/, "must be an event type"),
  reason: z.enum(["bounce", "complaint"]),
  /** A bounce's kind (`General`, `Suppressed`…); null for a complaint. */
  detail: z.string().max(40).nullable(),
  recipients: z.array(z.string().min(3).max(320)).min(1).max(RESEND_REPORT_MAX_RECIPIENTS),
  /** Unix seconds: when the control plane signed it. */
  issued_at: unixSeconds,
})
export type ResendReportDocument = z.infer<typeof resendReportDocumentSchema>

/** The pushed body: the document and the control plane's signature over it. */
export const signedResendReportSchema = z.strictObject({
  document: resendReportDocumentSchema,
  kid: keyIdSchema,
  signature: ed25519SignatureSchema,
})
export type SignedResendReport = z.infer<typeof signedResendReportSchema>
