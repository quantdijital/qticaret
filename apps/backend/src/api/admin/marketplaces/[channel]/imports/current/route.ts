import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { latestRun, runAnswer } from "../../../../../../workflows/marketplace/imports/runs"
import { channelOf } from "../../validators"

/** `GET /admin/marketplaces/:channel/imports/current`: the channel's newest run, or null. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const run = await latestRun(req.scope, channelOf(req))
  res.json({ run: run ? await runAnswer(req.scope, run) : null })
}
