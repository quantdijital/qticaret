import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { listProducts } from "../../../../../workflows/marketplace/listings-reads"
import type { AdminGetMarketplaceProductsType } from "../listing-validators"
import { channelOf } from "../validators"

/**
 * `GET /admin/marketplaces/:channel/products` (standard §3, the Products
 * tab): our products a page at a time, each with its listings' state on
 * the channel (counts by status, "değişiklik var", "pazaryerinde farklı").
 */
export async function GET(
  req: MedusaRequest<unknown, AdminGetMarketplaceProductsType>,
  res: MedusaResponse
): Promise<void> {
  const { q, listed, limit, offset } = req.validatedQuery
  const page = await listProducts(req.scope, channelOf(req), {
    ...(q ? { q } : {}),
    ...(listed === undefined ? {} : { listed }),
    limit,
    offset,
  })
  res.json({ ...page, limit, offset })
}
