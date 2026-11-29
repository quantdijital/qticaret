import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { removeFromRequest } from "../../closure"
import type { PostConfirmSlugType } from "../../validators"

/**
 * POST /admin/cp/tenants/:id/remove-setup (owner, step-up; F16.11, audit
 * 1.5): "Kurulumu kaldır" for a shop that never went live nor took an
 * order, the slug typed again. 202 with the run; nothing of it is undone.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<PostConfirmSlugType>,
  res: MedusaResponse
): Promise<void> {
  await removeFromRequest(req, res)
}
