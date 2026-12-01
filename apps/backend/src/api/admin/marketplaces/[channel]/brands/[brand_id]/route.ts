import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { putBrandMap } from "../../../../../../workflows/marketplace/listings-changes"
import { BRAND_ID } from "../../listing-validators"
import type { AdminPostBrandMapType } from "../../listing-validators"
import { channelOf } from "../../validators"

/**
 * `POST /admin/marketplaces/:channel/brands/:brand_id`: our brand mapped
 * to the marketplace's (its id where the channel has a list, else the text
 * it takes); both null removes the mapping.
 */
export async function POST(
  req: MedusaRequest<AdminPostBrandMapType>,
  res: MedusaResponse
): Promise<void> {
  const brandId = req.params["brand_id"] ?? ""
  if (!BRAND_ID.test(brandId)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.brand_unknown")
  }
  await putBrandMap(req.scope, channelOf(req), { brand_id: brandId, ...req.validatedBody })
  res.json({ brand_id: brandId, ...req.validatedBody })
}
