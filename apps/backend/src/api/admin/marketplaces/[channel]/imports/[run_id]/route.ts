import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { readRun, runAnswer } from "../../../../../../workflows/marketplace/imports/runs"
import { channelOf } from "../../validators"

/** `GET /admin/marketplaces/:channel/imports/:run_id`: the run with its counts; 404 for another channel's. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const run = await readRun(req.scope, channelOf(req), req.params["run_id"] ?? "")
  res.json({ run: await runAnswer(req.scope, run) })
}
