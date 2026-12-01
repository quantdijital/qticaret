import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { searchTrendyolCategories } from "../../../../../workflows/marketplace/reads"
import type { AdminGetTrendyolCategoriesType } from "../validators"

/** `GET /admin/marketplaces/trendyol/categories?q=`: cached categories whose path holds every word. */
export async function GET(
  req: MedusaRequest<unknown, AdminGetTrendyolCategoriesType>,
  res: MedusaResponse
): Promise<void> {
  res.json({ categories: await searchTrendyolCategories(req.scope, req.validatedQuery) })
}
