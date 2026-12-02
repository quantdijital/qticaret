import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { eraseMarketplaceBuyerWorkflow } from "../../../../workflows/legal/erase-marketplace-buyer"
import { AUDIT_RESULT } from "../../../http/audit/notes"
import type { AdminPostMarketplaceBuyerEraseType } from "../validators"

/**
 * POST /admin/marketplace-buyers/erase (D6): the orders a marketplace
 * buyer's KVKK request found, their personal data erased as a customer's
 * (addresses, phone, notes, parcels). Owner and admin by the role table,
 * proved again (`requireReauth`); recorded as a mutation with the order
 * ids and how many went (never who). No privacy request is opened: the
 * buyer has no customer record (adr/0092 §5); the audit entry is the trace.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostMarketplaceBuyerEraseType>,
  res: MedusaResponse
): Promise<void> {
  const orderIds = [...new Set(req.validatedBody.order_ids)]
  const { result } = await eraseMarketplaceBuyerWorkflow(req.scope).run({
    input: { order_ids: orderIds },
  })
  res.locals[AUDIT_RESULT] = { orders: result.orders, order_ids: orderIds }
  res.json({ erased: result })
}
