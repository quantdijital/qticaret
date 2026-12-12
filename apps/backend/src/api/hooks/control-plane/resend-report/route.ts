import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { SignedResendReport } from "@qticaret/types/control-plane"
import { controlPlaneConfig } from "../../../../lib/control-plane/config"
import { checkResendReport } from "../../../../lib/control-plane/resend-report"
import { logger } from "../../../../lib/logging"
import { applyResendReport } from "../../../../lib/messaging/email/resend-suppress"

const STATUS_OF: Readonly<Record<string, number>> = {
  "control_plane.document_invalid": 400,
  "signature.malformed": 401,
  "signature.unknown_key": 401,
  "signature.invalid": 401,
  "control_plane.wrong_tenant": 403,
  "control_plane.document_stale": 409,
}

/**
 * POST /hooks/control-plane/resend-report (adr/0036 Ek 2026-12-11): the
 * control plane hands this shop a Resend report about its own send (a
 * hard bounce or a complaint), signed with its key. Checked against
 * `CONTROL_PLANE_PUBLIC_KEYS` by `kid`, refused unless it is this shop's
 * (`TENANT_ID`) and fresh; then handled as `/hooks/resend` handles one,
 * once per Resend event id (a repeat answers 200 and changes nothing).
 * Unmanaged (no public keys), 404. A failure while suppressing throws: the
 * control plane answers Resend 5xx, and Resend tries again. The body is
 * already within its size and the strict schema (control-plane-routes.ts).
 * Logged by code, never an address.
 */
export async function POST(
  req: MedusaRequest<SignedResendReport>,
  res: MedusaResponse
): Promise<void> {
  res.setHeader("Cache-Control", "no-store")
  const config = controlPlaneConfig()
  if (!config.managed) {
    res.status(404).json({ type: "not_found", message: "control_plane.unmanaged" })
    return
  }
  const check = checkResendReport(req.validatedBody, {
    publicKeys: config.publicKeys,
    tenantId: config.tenantId,
    now: Math.floor(Date.now() / 1000),
  })
  if (!check.ok) {
    logger.warn({ event: "resend.report_refused", code: check.code })
    res.status(STATUS_OF[check.code] ?? 400).json({ type: "invalid_data", message: check.code })
    return
  }
  const { document } = check
  const outcome = await applyResendReport(req.scope, {
    eventId: document.event_id,
    eventType: document.event_type,
    suppression: { reason: document.reason, detail: document.detail },
    recipients: document.recipients,
  })
  res.json({ ok: true, duplicate: outcome === "duplicate" })
}
