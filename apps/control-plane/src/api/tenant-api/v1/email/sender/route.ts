import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { emailSenderView } from "../../../../../lib/email-relay/view"
import { tenantCallerOf } from "../../../../http/tenant-api"

/**
 * GET /tenant-api/v1/email/sender (a shop, signed; docs/27 M1): its own
 * sending domain, status and DNS records, for the panel's sender card.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const caller = tenantCallerOf(req)
  res.setHeader("Cache-Control", "no-store")
  if (!caller) {
    res.status(401).json({ type: "unauthorized", message: "signature.invalid" })
    return
  }
  res.status(200).json(await emailSenderView(req.scope, caller.tenantId))
}
