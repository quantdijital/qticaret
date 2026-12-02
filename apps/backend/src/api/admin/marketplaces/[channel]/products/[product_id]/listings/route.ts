import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { productListingPrices } from "../../../../../../../workflows/marketplace/listing-prices"
import { PRODUCT_ID } from "../../../listing-validators"
import { channelOf } from "../../../validators"

/**
 * `GET /admin/marketplaces/:channel/products/:product_id/listings` (T-P4):
 * the product's listings on the channel, each with our price, the price
 * the rule makes of it (worked out here) and its own override: the
 * Products tab's price window.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const productId = req.params["product_id"] ?? ""
  if (!PRODUCT_ID.test(productId)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.listings_none")
  }
  res.json({ listings: await productListingPrices(req.scope, channelOf(req), productId) })
}
