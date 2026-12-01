import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { listingStates } from "../../../../../../workflows/marketplace/listings-reads"
import type { AdminGetListingStatesType } from "../../listing-validators"
import { channelOf } from "../../validators"

/**
 * `GET /admin/marketplaces/:channel/listings/states?product_ids=a,b`: the
 * channel badge of a page of products (the product list and detail,
 * standard §3); a product never listed is absent.
 */
export async function GET(
  req: MedusaRequest<unknown, AdminGetListingStatesType>,
  res: MedusaResponse
): Promise<void> {
  res.json({
    states: await listingStates(req.scope, channelOf(req), req.validatedQuery.product_ids),
  })
}
