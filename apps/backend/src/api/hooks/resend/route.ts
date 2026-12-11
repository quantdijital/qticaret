import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { parseResendEvent, svixHeader } from "@qticaret/server-kit"
import { parseEnv } from "../../../lib/env"
import { tenantTag } from "../../../lib/messaging/email"
import {
  isOwnReport,
  recipientsOf,
  suppressionOf,
  verifyResendSignature,
} from "../../../lib/messaging/email/resend-webhook"
import { applyResendReport } from "../../../lib/messaging/email/resend-suppress"

/**
 * Resend's delivery reports straight to this shop (F9.6, adr/0036): a
 * signed report about its own send (its tenant tag) is handled once (its
 * Svix id): a hard bounce or a spam complaint puts its addresses on the
 * suppression list. Anything else is acknowledged and left.
 *
 * adr/0036 Ek 2026-12-11: on the shared account the one webhook is the
 * control plane's, which pushes each shop its own reports
 * (`/hooks/control-plane/resend-report`, the same handling). This route
 * stays for a shop with its own Resend webhook; without
 * `RESEND_WEBHOOK_SECRET` (the platform's shops) it refuses everything.
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const secret = parseEnv().RESEND_WEBHOOK_SECRET
  // The exact bytes Resend signed (`preserveRawBody` in MESSAGING_ROUTES)
  const raw: unknown = (req as { rawBody?: unknown }).rawBody
  const body = Buffer.isBuffer(raw) ? raw.toString("utf8") : typeof raw === "string" ? raw : ""
  const id = svixHeader(req.headers, "svix-id")
  if (
    !secret ||
    !verifyResendSignature({
      secret,
      id,
      timestamp: svixHeader(req.headers, "svix-timestamp"),
      signature: svixHeader(req.headers, "svix-signature"),
      body,
    })
  ) {
    res.status(401).json({ ok: false })
    return
  }
  const event = parseResendEvent(body)
  if (!event) {
    res.status(400).json({ ok: false })
    return
  }
  // Another shop's send on a shared account: acknowledged, not even recorded
  if (!isOwnReport(event, tenantTag())) {
    res.json({ ok: true })
    return
  }
  await applyResendReport(req.scope, {
    eventId: id,
    eventType: event.type,
    suppression: suppressionOf(event),
    recipients: recipientsOf(event),
  })
  res.json({ ok: true })
}
