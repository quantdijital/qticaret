import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { listBrandMaps } from "../../../../../workflows/marketplace/listings-changes"
import { channelOf } from "../validators"

/** `GET /admin/marketplaces/:channel/brands` (standard §4): our brands and how the channel knows them. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.json({ brands: await listBrandMaps(req.scope, channelOf(req)) })
}
