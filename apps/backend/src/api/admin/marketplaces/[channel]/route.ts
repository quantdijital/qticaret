import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { readOverview } from "../../../../workflows/marketplace/reads"
import { channelOf } from "./validators"

/** `GET /admin/marketplaces/:channel` (adr/0092, P2): the catalogue's state and the mappings' count. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.json({ overview: await readOverview(req.scope, channelOf(req)) })
}
