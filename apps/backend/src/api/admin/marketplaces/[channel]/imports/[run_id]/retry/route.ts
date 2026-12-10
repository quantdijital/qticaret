import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { catalogAdapter } from "../../../../../../../workflows/marketplace/adapters"
import { assertRunnable } from "../../../../../../../workflows/marketplace/core"
import { retryRun } from "../../../../../../../workflows/marketplace/imports/control"
import { runAnswer } from "../../../../../../../workflows/marketplace/imports/runs"
import type { AdminPostImportRetryType } from "../../../import-validators"
import { channelOf } from "../../../validators"

/**
 * `POST /admin/marketplaces/:channel/imports/:run_id/retry`: the failed
 * items (all, or those named) and any left pending worked again, as a
 * background job. 202 with the run.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostImportRetryType>,
  res: MedusaResponse
): Promise<void> {
  const channel = channelOf(req)
  await catalogAdapter(channel).open(req.scope)
  await assertRunnable(req.scope, channel, "import")
  const run = await retryRun(
    req.scope,
    channel,
    req.params["run_id"] ?? "",
    req.validatedBody.ids,
    req.auth_context.actor_id || null
  )
  res.status(202).json({ run: await runAnswer(req.scope, run) })
}
