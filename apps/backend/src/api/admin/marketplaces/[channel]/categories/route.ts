import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { searchCategories } from "../../../../../workflows/marketplace/reads"
import { channelOf } from "../validators"
import type { AdminGetMarketplaceCategoriesType } from "../validators"

/** `GET /admin/marketplaces/:channel/categories?q=`: cached categories whose path holds every word. */
export async function GET(
  req: MedusaRequest<unknown, AdminGetMarketplaceCategoriesType>,
  res: MedusaResponse
): Promise<void> {
  res.json({ categories: await searchCategories(req.scope, channelOf(req), req.validatedQuery) })
}
