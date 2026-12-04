import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { legacyOrderPage } from "../../../../../lib/migration/legacy-order-reads"
import { legacyOrderSummary } from "../../../../../lib/migration/legacy-order-view"
import type { StoreLegacyOrderListResponse } from "../../../../../lib/migration/legacy-order-view"
import type { GetLegacyOrdersType } from "./validators"

/**
 * GET /store/customers/me/legacy-orders (adr/0042 §4): the signed-in
 * customer's orders from the shop's old platform, newest first. Theirs by
 * the session's customer id alone, never by e-mail; erased ones left out.
 * Links in an order's detail are https only and are opened with
 * `rel="noopener noreferrer"` (`StoreLegacyOrder`).
 */
export async function GET(
  req: AuthenticatedMedusaRequest<unknown, GetLegacyOrdersType>,
  res: MedusaResponse<StoreLegacyOrderListResponse>
): Promise<void> {
  const { limit, offset } = req.validatedQuery as GetLegacyOrdersType
  const { rows, count } = await legacyOrderPage(
    req.scope,
    { customer_id: req.auth_context.actor_id, with_erased: false },
    { limit, offset }
  )
  res.setHeader("Cache-Control", "no-store")
  res.json({
    legacy_orders: rows.map((row) => legacyOrderSummary(row, "store")),
    count,
    limit,
    offset,
  })
}
