import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { pauseChannel } from "../../../../../workflows/marketplace/channel-pause"
import { channelOf } from "../validators"
import type { AdminPostChannelPauseType } from "../validators"

/**
 * `POST /admin/marketplaces/:channel/pause` (adr/0092 §7): the shop stops
 * the channel; `mode: "zero"` sends 0 stock once so nothing more sells.
 * Orders already sold are still fetched. Owner and admin (adr/0040).
 */
export async function POST(
  req: MedusaRequest<AdminPostChannelPauseType>,
  res: MedusaResponse
): Promise<void> {
  res.json(await pauseChannel(req.scope, channelOf(req), req.validatedBody.mode))
}
