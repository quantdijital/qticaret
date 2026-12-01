import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { refreshTrendyolCatalogWorkflow } from "../../../../../../workflows/marketplace/catalog"
import { readTrendyolOverview } from "../../../../../../workflows/marketplace/reads"

/**
 * `POST /admin/marketplaces/trendyol/catalog/refresh`: the category tree
 * read now (and the mapped categories' attributes), instead of waiting for
 * the weekly job.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { result } = await refreshTrendyolCatalogWorkflow(req.scope).run({ input: undefined })
  res.json({ result, trendyol: await readTrendyolOverview(req.scope) })
}
