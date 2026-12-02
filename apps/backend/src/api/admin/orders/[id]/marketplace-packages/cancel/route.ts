import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { requestSellerCancel } from "../../../../../../workflows/marketplace/seller-cancel"
import type { AdminPostMarketplaceCancelType } from "../validators"

/**
 * `POST /admin/orders/:id/marketplace-packages/cancel` ("Tedarik
 * edilemedi", T-P8): whole lines of a package not yet invoiced, with the
 * marketplace's reason. Kept on the package; the fulfillment job tells the
 * marketplace within two minutes and the order follows (stock let go, the
 * order lowered or cancelled). 202; 409 `marketplaces.cancel_pending` when
 * one already waits, 400 `marketplaces.cancel_not_allowed` past Picking.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostMarketplaceCancelType>,
  res: MedusaResponse
): Promise<void> {
  const { lines } = await requestSellerCancel(
    req.scope,
    req.params["id"] ?? "",
    req.validatedBody,
    req.auth_context.actor_id
  )
  res.status(202).json({ lines })
}
