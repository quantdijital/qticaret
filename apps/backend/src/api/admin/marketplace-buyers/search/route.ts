import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { errorSummary, logger } from "../../../../lib/logging"
import { findMarketplaceBuyerOrders } from "../../../../workflows/legal/erasure/marketplace-buyer"
import { auditContext, auditService } from "../../../http/audit/context"
import { AUDIT_RESULT } from "../../../http/audit/notes"
import { rejectRequest } from "../../../http/reject"
import type { AdminPostMarketplaceBuyerSearchType } from "../validators"

/**
 * POST /admin/marketplace-buyers/search (D6): a marketplace buyer's own
 * KVKK request, their orders found by the phone on the order, or a name
 * with an order number. Owner and admin by the role table; recorded first
 * as a sensitive read (no record, no answer), the entry holding only how
 * many were found and by what. Names show masked.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostMarketplaceBuyerSearchType>,
  res: MedusaResponse
): Promise<void> {
  const found = await findMarketplaceBuyerOrders(req.scope, req.validatedBody)
  try {
    await auditService(req).record({
      kind: "sensitive_read",
      action: "POST /admin/marketplace-buyers/search",
      resource_type: "order",
      resource_id: null,
      changes: { found: found.length, by_phone: Boolean(req.validatedBody.phone) },
      ...auditContext(req),
    })
  } catch (error) {
    logger.error({
      event: "audit.write_failed",
      action: "marketplace_buyer.search",
      err: errorSummary(error),
    })
    rejectRequest(
      req,
      res,
      503,
      { type: "temporarily_unavailable", message: "errors.temporarily_unavailable" },
      "audit_unavailable"
    )
    return
  }
  res.locals[AUDIT_RESULT] = { found: found.length }
  res.setHeader("cache-control", "no-store")
  res.json({ orders: found })
}
