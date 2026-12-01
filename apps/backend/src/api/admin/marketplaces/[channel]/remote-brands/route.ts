import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { openAdapter } from "../../../../../workflows/marketplace/adapters"
import { DEFAULT_MARKET } from "../../../../../lib/marketplaces/types"
import type { AdminGetRemoteBrandsType } from "../listing-validators"
import { channelOf } from "../validators"

/**
 * `GET /admin/marketplaces/:channel/remote-brands?q=`: the marketplace's
 * brands by name, for the brand mapping (a short read in the request,
 * through the shared bucket, as a leaf's attributes are; standard §2). A
 * channel without a brand list answers none.
 */
export async function GET(
  req: MedusaRequest<unknown, AdminGetRemoteBrandsType>,
  res: MedusaResponse
): Promise<void> {
  const adapter = await openAdapter(req.scope, channelOf(req))
  const brands = adapter.searchBrands
    ? await adapter.searchBrands({ market: DEFAULT_MARKET }, req.validatedQuery.q)
    : []
  res.json({ brands })
}
