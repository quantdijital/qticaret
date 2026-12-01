import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { catalogAdapter } from "../../../../../../workflows/marketplace/adapters"
import { assertRunnable } from "../../../../../../workflows/marketplace/core"
import { queueListingsJob } from "../../../../../../workflows/marketplace/listings-reads"
import { channelOf } from "../../validators"

/**
 * `POST /admin/marketplaces/:channel/listings/match` ("mevcut ilanları
 * eşle", entegrator-ozellikleri §7): every listing on the marketplace read
 * and matched to our variants by barcode, as a background job; the
 * unmatched ones are left alone. 202 with the job's id.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const channel = channelOf(req)
  await catalogAdapter(channel).open(req.scope)
  await assertRunnable(req.scope, channel, "listings")
  const job = await queueListingsJob(
    req.scope,
    { channel, action: "match", product_ids: [], force: false },
    req.auth_context.actor_id || null
  )
  res.status(202).json({ job_id: job.id })
}
