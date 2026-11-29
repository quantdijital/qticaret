import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { productForeignPrices } from "../../../../../workflows/international/manual-price-read"

/**
 * `GET /admin/products/:id/foreign-prices` (docs/24 §3 D2-1): each
 * variant's price in the international currency, the rate's and the one
 * set by hand, as Medusa amounts (29.99).
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  res.json(await productForeignPrices(req.scope, req.params["id"] ?? ""))
}
