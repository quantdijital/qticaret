import type { KeyObject } from "node:crypto"
import { verifyDocument } from "@qticaret/server-kit"
import {
  RESEND_REPORT_MAX_SKEW_SECONDS,
  RESEND_REPORT_PURPOSE,
  signedResendReportSchema,
} from "@qticaret/types/control-plane"
import type { ResendReportDocument } from "@qticaret/types/control-plane"

/**
 * The shop's checks of a Resend report the control plane pushed (adr/0036
 * Ek 2026-12-11), pure and in order: its shape (the contract's strict
 * schema), the control plane's signature by `kid` against
 * `CONTROL_PLANE_PUBLIC_KEYS`, that it is this shop's, then its time
 * (`issued_at` within five minutes either side). Handling it once is the
 * event id's (`applyResendReport`). Never throws on input.
 */
export type ResendReportRefusal =
  | "control_plane.document_invalid"
  | "signature.malformed"
  | "signature.unknown_key"
  | "signature.invalid"
  | "control_plane.wrong_tenant"
  | "control_plane.document_stale"

export type ResendReportCheck =
  { ok: true; document: ResendReportDocument } | { ok: false; code: ResendReportRefusal }

export function checkResendReport(
  raw: unknown,
  options: {
    publicKeys: ReadonlyMap<string, KeyObject>
    tenantId: string | null
    /** Unix seconds. */
    now: number
  }
): ResendReportCheck {
  const parsed = signedResendReportSchema.safeParse(raw)
  if (!parsed.success) {
    return { ok: false, code: "control_plane.document_invalid" }
  }
  const signed = parsed.data
  const verified = verifyDocument(RESEND_REPORT_PURPOSE, signed.document, signed, (kid) =>
    options.publicKeys.get(kid)
  )
  if (!verified.ok) {
    return { ok: false, code: verified.code }
  }
  // No configured id is no shop's: closed by default
  if (options.tenantId === null || signed.document.tenant_id !== options.tenantId) {
    return { ok: false, code: "control_plane.wrong_tenant" }
  }
  if (Math.abs(options.now - signed.document.issued_at) > RESEND_REPORT_MAX_SKEW_SECONDS) {
    return { ok: false, code: "control_plane.document_stale" }
  }
  return { ok: true, document: signed.document }
}
