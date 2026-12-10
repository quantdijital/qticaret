import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { catalogAdapter } from "../../../../../workflows/marketplace/adapters"
import { assertRunnable } from "../../../../../workflows/marketplace/core"
import { startScan } from "../../../../../workflows/marketplace/imports/control"
import { runAnswer } from "../../../../../workflows/marketplace/imports/runs"
import type { AdminPostImportScanType } from "../import-validators"
import { channelOf } from "../validators"

/**
 * `POST /admin/marketplaces/:channel/imports` ("pazaryerinden ürün çek",
 * adr/0092 Ek 2026-12-03): a scan of the seller's products as a background
 * job; nothing is written to the catalogue. 202 with the run. No account:
 * 400; paused or bound elsewhere: 409; a run working: 409
 * `marketplaces.import_active`.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostImportScanType>,
  res: MedusaResponse
): Promise<void> {
  const channel = channelOf(req)
  await catalogAdapter(channel).open(req.scope)
  await assertRunnable(req.scope, channel, "import")
  const run = await startScan(
    req.scope,
    channel,
    req.validatedBody.include_archived,
    req.auth_context.actor_id || null
  )
  res.status(202).json({ run: await runAnswer(req.scope, run) })
}
