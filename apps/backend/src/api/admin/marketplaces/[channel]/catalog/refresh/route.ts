import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { catalogAdapter } from "../../../../../../workflows/marketplace/adapters"
import { readOverview } from "../../../../../../workflows/marketplace/reads"
import { queueCatalogRefresh } from "../../../../../../workflows/marketplace/refresh-queue"
import { channelOf } from "../../validators"

/**
 * `POST /admin/marketplaces/:channel/catalog/refresh`: the category tree
 * (and the mapped categories' attributes) read now instead of waiting for
 * the weekly job, as a background job (security review O3): answered 202
 * with the overview (`refresh_running`), the panel reads it again until
 * the run ends. One at a time with the weekly job: 409
 * `marketplaces.refresh_running` while one runs. No account, 400 at once.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const channel = channelOf(req)
  await catalogAdapter(channel).open(req.scope)
  await queueCatalogRefresh(req.scope, channel, req.auth_context.actor_id || null)
  res.status(202).json({ overview: await readOverview(req.scope, channel) })
}
