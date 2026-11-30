import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { supportPostMessageSchema } from "@qticaret/types/control-plane"
import { postShopMessage } from "../../../../../lib/support-desk/tenant"
import { answeringSupportConflicts, supportCaller } from "../../../../http/support-desk"

/**
 * POST /tenant-api/v1/support/messages (a shop, signed): its answer on one
 * of its own open requests; 409 `support.closed` or `support.thread_full`.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const caller = supportCaller(req, res, supportPostMessageSchema, req.body)
  if (caller) {
    const answer = await answeringSupportConflicts(res, () =>
      postShopMessage(req.scope, caller.tenantId, caller.body)
    )
    if (answer) {
      res.json(answer)
    }
  }
}
