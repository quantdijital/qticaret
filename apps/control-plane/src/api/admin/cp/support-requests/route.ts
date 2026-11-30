import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { staffList } from "../../../../lib/support-desk/staff"
import type { GetSupportRequestsType } from "./validators"

/**
 * GET /admin/cp/support-requests (every role; adr/0061 Ek "Destek
 * talepleri"): the inbox across shops, or one shop's (`tenant_id`), by
 * state and category, most recent activity first.
 */
export async function GET(
  req: AuthenticatedMedusaRequest<unknown, GetSupportRequestsType>,
  res: MedusaResponse
): Promise<void> {
  const query = req.validatedQuery
  res.json(
    await staffList(req.scope, {
      state: query.state,
      tenantId: query.tenant_id,
      category: query.category,
      offset: query.offset,
      limit: query.limit,
    })
  )
}
