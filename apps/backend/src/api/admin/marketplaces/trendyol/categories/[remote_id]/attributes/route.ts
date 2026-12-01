import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { readTrendyolAttributes } from "../../../../../../../workflows/marketplace/reads"
import { REMOTE_ID } from "../../../validators"

/**
 * `GET /admin/marketplaces/trendyol/categories/:remote_id/attributes`: a
 * cached leaf's attributes, read from Trendyol and cached the first time.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const raw = req.params["remote_id"] ?? ""
  if (!REMOTE_ID.test(raw)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.category_unknown")
  }
  const found = await readTrendyolAttributes(req.scope, Number(raw))
  if (!found) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.category_unknown")
  }
  res.json(found)
}
