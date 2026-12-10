import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { cancelRun } from "../../../../../../../workflows/marketplace/imports/control"
import { runAnswer } from "../../../../../../../workflows/marketplace/imports/runs"
import type { AdminPostImportCancelType } from "../../../import-validators"
import { channelOf } from "../../../validators"

/**
 * `POST /admin/marketplaces/:channel/imports/:run_id/cancel`: stopped at
 * once before the import, after the product in hand during it (what was
 * imported stays). A finished run: 409 `marketplaces.import_finished`.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostImportCancelType>,
  res: MedusaResponse
): Promise<void> {
  const run = await cancelRun(req.scope, channelOf(req), req.params["run_id"] ?? "")
  res.json({ run: await runAnswer(req.scope, run) })
}
