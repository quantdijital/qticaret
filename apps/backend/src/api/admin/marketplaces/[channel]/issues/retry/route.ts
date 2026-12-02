import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { assertRunnable } from "../../../../../../workflows/marketplace/core"
import { retryIssues } from "../../../../../../workflows/marketplace/listings-reads"
import type { AdminPostIssueRetryType } from "../../listing-validators"
import { channelOf } from "../../validators"

/**
 * `POST /admin/marketplaces/:channel/issues/retry` ("tekrar dene",
 * standard §3, a row or many): the listings' variants sent again as a
 * background job, their content forced; 202 with the job's id. Only
 * listing issues; the others' jobs retry on their own (400).
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostIssueRetryType>,
  res: MedusaResponse
): Promise<void> {
  const channel = channelOf(req)
  await assertRunnable(req.scope, channel, "listings")
  const job = await retryIssues(
    req.scope,
    channel,
    req.validatedBody.ids,
    req.auth_context.actor_id || null
  )
  res.status(202).json({ job_id: job.id })
}
