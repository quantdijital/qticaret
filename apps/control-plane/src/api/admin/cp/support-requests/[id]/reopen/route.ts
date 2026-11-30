import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { staffStatus } from "../../../../../../lib/support-desk/staff"
import { answeringSupportConflicts } from "../../../../../http/support-desk"
import { paramOf } from "../../../tenants/params"

/** POST /admin/cp/support-requests/:id/reopen (owner, operator, finance). */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const answer = await answeringSupportConflicts(res, () =>
    staffStatus(req.scope, paramOf(req, "id"), "reopen")
  )
  if (answer) {
    res.json(answer)
  }
}
