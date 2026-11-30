import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { supportThreadQuerySchema } from "@qticaret/types/control-plane"
import { shopThread } from "../../../../../lib/support-desk/tenant"
import { supportCaller } from "../../../../http/support-desk"

/**
 * GET /tenant-api/v1/support/thread?id= (a shop, signed): one of its own
 * requests and its public messages, oldest first; staff's internal notes
 * are never read for it. Another shop's request is a 404 as none is.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const caller = supportCaller(req, res, supportThreadQuerySchema, req.query)
  if (caller) {
    res.json(await shopThread(req.scope, caller.tenantId, caller.body.id))
  }
}
