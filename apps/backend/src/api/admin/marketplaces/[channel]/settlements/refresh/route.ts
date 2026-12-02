import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { refreshSettlements } from "../../../../../../workflows/marketplace/settlements-reads"
import { channelOf } from "../../validators"

/**
 * `POST /admin/marketplaces/:channel/settlements/refresh` ("Yenile"): the
 * statement read now, as the daily job does; 409 while a run holds it.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const result = await refreshSettlements(req.scope, channelOf(req))
  res.json(result)
}
