import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { recordSensitiveRead } from "../../../http/audit/sensitive-read"
import { legacyOrderById } from "../../../../lib/migration/legacy-order-archive"
import { legacyOrderView } from "../../../../lib/migration/legacy-order-view"
import type { AdminLegacyOrderResponse } from "../../../../lib/migration/legacy-order-view"

/**
 * GET /admin/legacy-orders/:id (adr/0042 §4): one old order by its id, a
 * guest's too, in the same view as the customer page's
 * (`/admin/customers/:id/legacy-orders/:order_id`): the shop's own notes
 * and its source included, an erased one in its erased form, marked.
 * Links are https only, opened with `rel="noopener noreferrer"`.
 *
 * Audited here rather than by `SENSITIVE_READS`: the read is recorded
 * against the order's customer (as the customer page's reads are), so a
 * KVKK lookup by customer finds it; a guest's against the order. Recorded
 * before the answer; no record, no answer (503).
 */
export async function GET(
  req: AuthenticatedMedusaRequest,
  // Untyped as `recordSensitiveRead` takes it; the answer is typed below
  res: MedusaResponse
): Promise<void> {
  const orderId = req.params["id"] ?? ""
  const row = await legacyOrderById(req.scope, orderId)
  const customerId = typeof row["customer_id"] === "string" ? row["customer_id"] : null
  const recorded = customerId
    ? await recordSensitiveRead(req, res, "customer", false, {
        resourceId: customerId,
        details: { legacy_order_id: String(row["id"]) },
      })
    : await recordSensitiveRead(req, res, "legacy_order", false)
  if (!recorded) {
    return
  }
  res.setHeader("Cache-Control", "no-store")
  const body: AdminLegacyOrderResponse = { legacy_order: legacyOrderView(row, "admin") }
  res.json(body)
}
