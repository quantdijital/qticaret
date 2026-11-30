import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { mailboxIn } from "../../../../workflows/modules"
import { shopsOf } from "../ai/shops"
import { mailboxOrderView } from "./validators"
import type { GetMailboxOrdersType } from "./validators"

/**
 * GET /admin/cp/mailbox-orders (owner; docs/27 M7): the shops' requests
 * for more mailboxes, the pending first, newest first, 100 at most;
 * `status` narrows them. Each names its shop.
 */
export async function GET(
  req: AuthenticatedMedusaRequest<unknown, GetMailboxOrdersType>,
  res: MedusaResponse
): Promise<void> {
  const rows = await mailboxIn(req.scope).listOrders({
    status: req.validatedQuery.status ?? null,
    take: 100,
  })
  const shops = await shopsOf(
    req,
    rows.map((row) => row.tenant_id)
  )
  res.setHeader("Cache-Control", "no-store")
  res.json({ orders: rows.map((row) => mailboxOrderView(row, shops.get(row.tenant_id) ?? null)) })
}
