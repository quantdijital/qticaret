import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  CUSTOMER_ID,
  legacyOrderNotFound,
  legacyOrderPage,
} from "../../../../../lib/migration/legacy-order-reads"
import { legacyOrderSummary } from "../../../../../lib/migration/legacy-order-view"
import type { AdminLegacyOrderListResponse } from "../../../../../lib/migration/legacy-order-view"
import type { GetLegacyOrdersType } from "../../../../store/customers/me/legacy-orders/validators"

/**
 * GET /admin/customers/:id/legacy-orders (adr/0042 §4): the customer's
 * orders from the shop's old platform, newest first, for the panel's
 * customer page. Bound to this customer only (`customer_id`), never matched
 * by e-mail; erased ones included and marked. Who may: every staff role
 * that reads customers and orders (`guardStaffRoles`, adr/0040).
 */
export async function GET(
  req: AuthenticatedMedusaRequest<unknown, GetLegacyOrdersType>,
  res: MedusaResponse<AdminLegacyOrderListResponse>
): Promise<void> {
  const customerId = req.params["id"] ?? ""
  if (!CUSTOMER_ID.test(customerId)) {
    throw legacyOrderNotFound()
  }
  const { limit, offset } = req.validatedQuery as GetLegacyOrdersType
  const { rows, count } = await legacyOrderPage(
    req.scope,
    { customer_id: customerId, with_erased: true },
    { limit, offset }
  )
  res.json({
    legacy_orders: rows.map((row) => legacyOrderSummary(row, "admin")),
    count,
    limit,
    offset,
  })
}
