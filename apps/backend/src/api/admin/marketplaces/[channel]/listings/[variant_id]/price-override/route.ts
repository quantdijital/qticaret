import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { setPriceOverride } from "../../../../../../../workflows/marketplace/listings-changes"
import { VARIANT_ID } from "../../../listing-validators"
import type { AdminPostPriceOverrideType } from "../../../listing-validators"
import { channelOf } from "../../../validators"

/**
 * `POST /admin/marketplaces/:channel/listings/:variant_id/price-override`
 * (T-P4, pazaryeri.md §5): the listing's own percent, fixed amount,
 * rounding, stock buffer or a fixed sale price over the channel's rule;
 * `null` goes back to the channel's. The price is still worked out on the
 * server; the stock run sends it within the next minutes.
 */
export async function POST(
  req: MedusaRequest<AdminPostPriceOverrideType>,
  res: MedusaResponse
): Promise<void> {
  const variantId = req.params["variant_id"] ?? ""
  if (!VARIANT_ID.test(variantId)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.listings_none")
  }
  const priceOverride = await setPriceOverride(
    req.scope,
    channelOf(req),
    variantId,
    req.validatedBody.price_override
  )
  res.json({ price_override: priceOverride })
}
