import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  CUSTOMER_ID,
  legacyOrderNotFound,
  legacyOrderOf,
} from "../../../../../../lib/migration/legacy-order-reads"
import { legacyOrderView } from "../../../../../../lib/migration/legacy-order-view"
import type { AdminLegacyOrderResponse } from "../../../../../../lib/migration/legacy-order-view"

/**
 * GET /admin/customers/:id/legacy-orders/:order_id (adr/0042 §4): one old
 * order of this customer's, the shop's own notes and its source included;
 * an erased one in its erased form, marked. Another customer's answers 404.
 * Links are https only, opened with `rel="noopener noreferrer"`.
 */
export async function GET(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<AdminLegacyOrderResponse>
): Promise<void> {
  const customerId = req.params["id"] ?? ""
  if (!CUSTOMER_ID.test(customerId)) {
    throw legacyOrderNotFound()
  }
  const row = await legacyOrderOf(
    req.scope,
    { customer_id: customerId, with_erased: true },
    req.params["order_id"] ?? ""
  )
  res.json({ legacy_order: legacyOrderView(row, "admin") })
}
