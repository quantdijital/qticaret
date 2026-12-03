import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { catalogAdapter } from "../../../../../../../workflows/marketplace/adapters"
import { assertRunnable } from "../../../../../../../workflows/marketplace/core"
import { startImport } from "../../../../../../../workflows/marketplace/imports/control"
import { runAnswer } from "../../../../../../../workflows/marketplace/imports/runs"
import type { AdminPostImportStartType } from "../../../import-validators"
import { channelOf } from "../../../validators"

/**
 * `POST /admin/marketplaces/:channel/imports/:run_id/start`: the chosen
 * items imported with the shop's options, as a background job. 202 with
 * the run. New products past the package's limit: 403
 * `marketplaces.import_plan_limit`.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostImportStartType>,
  res: MedusaResponse
): Promise<void> {
  const channel = channelOf(req)
  await catalogAdapter(channel).open(req.scope)
  await assertRunnable(req.scope, channel, "import")
  const run = await startImport(
    req.scope,
    channel,
    req.params["run_id"] ?? "",
    req.validatedBody,
    req.auth_context.actor_id || null
  )
  res.status(202).json({ run: await runAnswer(req.scope, run) })
}
