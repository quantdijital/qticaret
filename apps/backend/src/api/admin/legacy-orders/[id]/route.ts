import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { legacyOrderById } from "../../../../lib/migration/legacy-order-archive"
import { legacyOrderView } from "../../../../lib/migration/legacy-order-view"
import type { AdminLegacyOrderResponse } from "../../../../lib/migration/legacy-order-view"

/**
 * GET /admin/legacy-orders/:id (adr/0042 §4): one old order by its id, a
 * guest's too, in the same view as the customer page's
 * (`/admin/customers/:id/legacy-orders/:order_id`): the shop's own notes
 * and its source included, an erased one in its erased form, marked.
 * Audited (`SENSITIVE_READS`).
 */
export async function GET(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<AdminLegacyOrderResponse>
): Promise<void> {
  const row = await legacyOrderById(req.scope, req.params["id"] ?? "")
  res.setHeader("Cache-Control", "no-store")
  res.json({ legacy_order: legacyOrderView(row, "admin") })
}
