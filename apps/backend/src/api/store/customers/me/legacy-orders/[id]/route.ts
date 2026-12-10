import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { legacyOrderOf } from "../../../../../../lib/migration/legacy-order-reads"
import { legacyOrderView } from "../../../../../../lib/migration/legacy-order-view"
import type { StoreLegacyOrderResponse } from "../../../../../../lib/migration/legacy-order-view"

/**
 * GET /store/customers/me/legacy-orders/:id (adr/0042 §4): one old order
 * of the signed-in customer's. Another customer's, an unbound, an erased
 * and an unknown id answer the same 404 from the same single query. The
 * notes are the ones the shop sent the customer only; `tracking[].url` and
 * `invoice.url` are https only, opened with `rel="noopener noreferrer"`.
 */
export async function GET(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<StoreLegacyOrderResponse>
): Promise<void> {
  const row = await legacyOrderOf(
    req.scope,
    { customer_id: req.auth_context.actor_id, with_erased: false },
    req.params["id"] ?? ""
  )
  res.setHeader("Cache-Control", "no-store")
  res.json({ legacy_order: legacyOrderView(row, "store") })
}
