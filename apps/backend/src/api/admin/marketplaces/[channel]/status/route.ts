import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { readStatus } from "../../../../../workflows/marketplace/status"
import { channelOf } from "../validators"

/**
 * `GET /admin/marketplaces/:channel/status` (standard §3): the channel's
 * state, where its account is bound, each kind's last sync and age, and
 * the open issues' count: every tab's head line.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.json({ status: await readStatus(req.scope, channelOf(req)) })
}
