import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { readMappings } from "../../../../../workflows/marketplace/reads"
import { channelOf } from "../validators"

/** `GET /admin/marketplaces/:channel/mappings`: our categories mapped, each with what it still misses. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.json({ mappings: await readMappings(req.scope, channelOf(req)) })
}
