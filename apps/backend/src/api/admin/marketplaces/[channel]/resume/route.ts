import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { resumeChannel } from "../../../../../workflows/marketplace/channel-pause"
import { channelOf } from "../validators"

/**
 * `POST /admin/marketplaces/:channel/resume` (adr/0092 §7): a channel the
 * shop paused runs again; the next stock run sends every line. Owner and
 * admin (adr/0040).
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.json(await resumeChannel(req.scope, channelOf(req)))
}
