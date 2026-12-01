import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { readTrendyolOverview } from "../../../../workflows/marketplace/reads"

/** `GET /admin/marketplaces/trendyol` (adr/0092, P2): the catalogue's state and the mappings' count. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.json({ trendyol: await readTrendyolOverview(req.scope) })
}
