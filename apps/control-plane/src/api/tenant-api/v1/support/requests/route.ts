import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { supportCreateRequestSchema } from "@qticaret/types/control-plane"
import { z } from "zod"
import { listShopRequests, openShopRequest } from "../../../../../lib/support-desk/tenant"
import { answeringSupportConflicts, supportCaller } from "../../../../http/support-desk"

/**
 * GET /tenant-api/v1/support/requests (a shop, signed; adr/0061 Ek "Destek
 * talepleri"): the signing shop's newest requests and its unread staff
 * answers. No parameter: no other shop's can be asked for.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const caller = supportCaller(req, res, z.strictObject({}), req.query)
  if (caller) {
    res.json(await listShopRequests(req.scope, caller.tenantId))
  }
}

/**
 * POST /tenant-api/v1/support/requests: a new request and its first
 * message, by the shop user named in it; 409 `support.too_many_open` or
 * `support.daily_limit` past the shop's limits.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const caller = supportCaller(req, res, supportCreateRequestSchema, req.body)
  if (caller) {
    const answer = await answeringSupportConflicts(res, () =>
      openShopRequest(req.scope, caller.tenantId, caller.body)
    )
    if (answer) {
      res.status(201).json(answer)
    }
  }
}
