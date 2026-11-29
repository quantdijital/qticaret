import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import type { ResidencyAnswersType } from "../../../../../lib/international/residency"
import {
  cartResidencyView,
  declareResidency,
} from "../../../../../workflows/international/residency"

/**
 * GET /store/carts/:id/residency (docs/24 D1-6): whether the cart asks the
 * buyer's citizenship and residence (a foreign-currency cart with a
 * service line, the shop's setting on), the answers given, and whether
 * they mean paying in lira. Only this storefront's open cart.
 */
export async function GET(req: MedusaStoreRequest, res: MedusaResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store")
  res.json({
    residency: await cartResidencyView(
      req.scope,
      req.params["id"] ?? "",
      req.publishable_key_context.sales_channel_ids
    ),
  })
}

/** POST /store/carts/:id/residency: the two answers kept on the cart; answered as GET reads it. */
export async function POST(
  req: MedusaStoreRequest<ResidencyAnswersType>,
  res: MedusaResponse
): Promise<void> {
  res.setHeader("Cache-Control", "no-store")
  res.json({
    residency: await declareResidency(
      req.scope,
      req.params["id"] ?? "",
      req.publishable_key_context.sales_channel_ids,
      req.validatedBody
    ),
  })
}
