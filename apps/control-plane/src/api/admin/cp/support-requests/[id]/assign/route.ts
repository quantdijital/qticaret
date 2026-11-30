import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { staffAssign } from "../../../../../../lib/support-desk/staff"
import { paramOf } from "../../../tenants/params"
import type { PostSupportAssignType } from "../../validators"

/** POST /admin/cp/support-requests/:id/assign (owner, operator, finance): who looks after it. */
export async function POST(
  req: AuthenticatedMedusaRequest<PostSupportAssignType>,
  res: MedusaResponse
): Promise<void> {
  res.json(await staffAssign(req.scope, paramOf(req, "id"), req.validatedBody.assignee_id))
}
