import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { supportReadSchema } from "@qticaret/types/control-plane"
import { markShopRead } from "../../../../../lib/support-desk/tenant"
import { supportCaller } from "../../../../http/support-desk"

/** POST /tenant-api/v1/support/read (a shop, signed): its staff answers on a request read. */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const caller = supportCaller(req, res, supportReadSchema, req.body)
  if (caller) {
    res.json(await markShopRead(req.scope, caller.tenantId, caller.body.request_id))
  }
}
