import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { emailCreditsStatusOf } from "../../../../../lib/email-credits/credits"
import { tenantCallerOf } from "../../../../http/tenant-api"

/**
 * GET /tenant-api/v1/email/credits (a shop, signed; docs/27 M2): its
 * marketing e-mail credits (the month's allowance and bought ones), the
 * month's use, its transactional count against the fair-use line, the
 * packs offered and its pending request. The shop is the signature's; the
 * time is the server's.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const caller = tenantCallerOf(req)
  res.setHeader("Cache-Control", "no-store")
  if (!caller) {
    res.status(401).json({ type: "unauthorized", message: "signature.invalid" })
    return
  }
  res.status(200).json(await emailCreditsStatusOf(req.scope, caller.tenantId, new Date()))
}
