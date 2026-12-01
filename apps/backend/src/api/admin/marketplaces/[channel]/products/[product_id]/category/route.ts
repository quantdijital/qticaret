import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { setCategoryOverride } from "../../../../../../../workflows/marketplace/listings-changes"
import { listingStates } from "../../../../../../../workflows/marketplace/listings-reads"
import { PRODUCT_ID } from "../../../listing-validators"
import type { AdminPostCategoryOverrideType } from "../../../listing-validators"
import { channelOf } from "../../../validators"

/**
 * `POST /admin/marketplaces/:channel/products/:product_id/category`
 * (standard §4): the product listed under its own leaf category instead of
 * its mapped one; `null` goes back to the mapping. Marks its listings
 * changed: the shop sends them again.
 */
export async function POST(
  req: MedusaRequest<AdminPostCategoryOverrideType>,
  res: MedusaResponse
): Promise<void> {
  const channel = channelOf(req)
  const productId = req.params["product_id"] ?? ""
  if (!PRODUCT_ID.test(productId)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.listings_none")
  }
  await setCategoryOverride(req.scope, channel, productId, req.validatedBody.remote_category_id)
  const [state] = await listingStates(req.scope, channel, [productId])
  res.json({ listing: state ?? null })
}
