import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { purgeFromRequest } from "../../closure"
import type { PostConfirmSlugType } from "../../validators"

/**
 * POST /admin/cp/tenants/:id/purge (owner, step-up; F16.11): "Kalıcı sil"
 * for a closed shop past its retention window, the slug typed again. 202
 * with the run; nothing of it is undone.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<PostConfirmSlugType>,
  res: MedusaResponse
): Promise<void> {
  await purgeFromRequest(req, res)
}
