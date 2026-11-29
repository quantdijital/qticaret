import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { setManualPriceWorkflow } from "../../../../../../workflows/international/manual-price"
import { productForeignPrices } from "../../../../../../workflows/international/manual-price-read"
import type { AdminDeleteForeignPriceType, AdminPostForeignPriceType } from "../validators"

const actorOf = (req: AuthenticatedMedusaRequest) =>
  req.auth_context.actor_type === "user" ? req.auth_context.actor_id : null

/**
 * `POST /admin/products/:id/foreign-prices/:variant_id` (docs/24 §3
 * D2-1): the variant's hand-set price in the international currency, in
 * whole cents; it overrides the rate's from now on. Answers as the read.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostForeignPriceType>,
  res: MedusaResponse
): Promise<void> {
  const productId = req.params["id"] ?? ""
  await setManualPriceWorkflow(req.scope).run({
    input: {
      product_id: productId,
      variant_id: req.params["variant_id"] ?? "",
      currency_code: req.validatedBody.currency_code,
      amount: req.validatedBody.amount,
      actor_id: actorOf(req),
    },
  })
  res.json(await productForeignPrices(req.scope, productId))
}

/**
 * `DELETE /admin/products/:id/foreign-prices/:variant_id?currency_code=`:
 * the hand-set price cleared; the variant goes back to the rate's price at once.
 */
export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const productId = req.params["id"] ?? ""
  const query = req.validatedQuery as unknown as AdminDeleteForeignPriceType
  await setManualPriceWorkflow(req.scope).run({
    input: {
      product_id: productId,
      variant_id: req.params["variant_id"] ?? "",
      currency_code: query.currency_code,
      amount: null,
      actor_id: actorOf(req),
    },
  })
  res.json(await productForeignPrices(req.scope, productId))
}
