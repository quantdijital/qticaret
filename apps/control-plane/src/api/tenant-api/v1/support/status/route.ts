import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { supportStatusSchema } from "@qticaret/types/control-plane"
import { setShopStatus } from "../../../../../lib/support-desk/tenant"
import { answeringSupportConflicts, supportCaller } from "../../../../http/support-desk"

/**
 * POST /tenant-api/v1/support/status (a shop, signed): one of its own
 * requests closed or opened again (reopening counts against its open limit).
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const caller = supportCaller(req, res, supportStatusSchema, req.body)
  if (caller) {
    const answer = await answeringSupportConflicts(res, () =>
      setShopStatus(req.scope, caller.tenantId, caller.body)
    )
    if (answer) {
      res.json(answer)
    }
  }
}
