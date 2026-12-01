import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { readTrendyolAttributes } from "../../../../../../../workflows/marketplace/reads"
import { fetchTrendyolAttributesOnce } from "../../../../../../../workflows/marketplace/refresh"
import { REMOTE_ID } from "../../../validators"

const remoteIdOf = (req: MedusaRequest): string => {
  const raw = req.params["remote_id"] ?? ""
  if (!REMOTE_ID.test(raw)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.category_unknown")
  }
  return raw
}

/**
 * `GET /admin/marketplaces/trendyol/categories/:remote_id/attributes`: a
 * cached category's attributes as cached, `attributes: null` while never
 * read. Asks Trendyol nothing (security review O1).
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const found = await readTrendyolAttributes(req.scope, remoteIdOf(req))
  if (!found) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.category_unknown")
  }
  res.json(found)
}

/**
 * `POST /admin/marketplaces/trendyol/categories/:remote_id/attributes`: a
 * cached leaf's attributes read from Trendyol when not cached yet (owner
 * and admin, rate limited, one read per category however many ask); a
 * list already cached is answered as it is.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const remoteId = remoteIdOf(req)
  const found = await readTrendyolAttributes(req.scope, remoteId)
  if (!found) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.category_unknown")
  }
  if (found.attributes) {
    res.json(found)
    return
  }
  res.json({ ...found, attributes: await fetchTrendyolAttributesOnce(req.scope, remoteId) })
}
