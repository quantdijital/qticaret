import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { closeFromRequest } from "../../closure"
import type { PostCloseTenantType } from "../../validators"

/**
 * POST /admin/cp/tenants/:id/close (owner, step-up; F16.11): "Mağazayı
 * kapat" with the slug typed again and the reason. 202 with the run
 * (final backup, stop, `closed`); its data is kept for its retention window.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<PostCloseTenantType>,
  res: MedusaResponse
): Promise<void> {
  await closeFromRequest(req, res)
}
