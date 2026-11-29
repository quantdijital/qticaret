import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { reopenFromRequest } from "../../closure"
import type { PostStatusMoveType } from "../../validators"

/**
 * POST /admin/cp/tenants/:id/reopen (owner, step-up; F16.11): a closed
 * shop whose data is still here opened again with the reason, then
 * started (202 with the start's run).
 */
export async function POST(
  req: AuthenticatedMedusaRequest<PostStatusMoveType>,
  res: MedusaResponse
): Promise<void> {
  await reopenFromRequest(req, res)
}
