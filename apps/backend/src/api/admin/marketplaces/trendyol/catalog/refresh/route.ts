import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { trendyolAccountOf } from "../../../../../../workflows/marketplace/catalog"
import { readTrendyolOverview } from "../../../../../../workflows/marketplace/reads"
import { queueTrendyolCatalogRefresh } from "../../../../../../workflows/marketplace/refresh-queue"

/**
 * `POST /admin/marketplaces/trendyol/catalog/refresh`: the category tree
 * (and the mapped categories' attributes) read now instead of waiting for
 * the weekly job, as a background job (security review O3): answered 202
 * with the overview (`refresh_running`), the panel reads it again until
 * the run ends. One at a time with the weekly job: 409
 * `marketplaces.refresh_running` while one runs. No account, 400 at once.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await trendyolAccountOf(req.scope)
  await queueTrendyolCatalogRefresh(req.scope, req.auth_context.actor_id || null)
  res.status(202).json({ trendyol: await readTrendyolOverview(req.scope) })
}
