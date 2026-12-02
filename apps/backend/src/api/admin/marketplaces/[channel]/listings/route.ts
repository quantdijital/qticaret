import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { queueListingsJob } from "../../../../../workflows/marketplace/listings-reads"
import { assertRunnable } from "../../../../../workflows/marketplace/core"
import { catalogAdapter } from "../../../../../workflows/marketplace/adapters"
import type { AdminPostListingsType } from "../listing-validators"
import { channelOf } from "../validators"

/**
 * `POST /admin/marketplaces/:channel/listings` ("gönder", standard §3):
 * the products' variants sent as a background job (every marketplace call
 * in the worker); 202 with the job's id. A barcode the marketplace already
 * lists is matched, not created. No account: 400; paused or bound
 * elsewhere: 409 at once; a push running: 409 `listings_running`.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostListingsType>,
  res: MedusaResponse
): Promise<void> {
  const channel = channelOf(req)
  await catalogAdapter(channel).open(req.scope)
  await assertRunnable(req.scope, channel, "listings")
  const job = await queueListingsJob(
    req.scope,
    { channel, action: "push", ...req.validatedBody },
    req.auth_context.actor_id || null
  )
  res.status(202).json({ job_id: job.id })
}
