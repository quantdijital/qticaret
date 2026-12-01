import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { readAttributes } from "../../../../../../../workflows/marketplace/reads"
import { fetchAttributesOnce } from "../../../../../../../workflows/marketplace/refresh"
import { REMOTE_ID, channelOf } from "../../../validators"

const remoteIdOf = (req: MedusaRequest): string => {
  const raw = req.params["remote_id"] ?? ""
  if (!REMOTE_ID.test(raw)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.category_unknown")
  }
  return raw
}

/**
 * `GET /admin/marketplaces/:channel/categories/:remote_id/attributes`: a
 * cached category's attributes as cached, `attributes: null` while never
 * read. Asks the marketplace nothing (security review O1).
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const found = await readAttributes(req.scope, channelOf(req), remoteIdOf(req))
  if (!found) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.category_unknown")
  }
  res.json(found)
}

/**
 * `POST /admin/marketplaces/:channel/categories/:remote_id/attributes`: a
 * cached leaf's attributes read from the marketplace when not cached yet
 * (owner and admin, rate limited, one read per category however many
 * ask); a list already cached is answered as it is.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const channel = channelOf(req)
  const remoteId = remoteIdOf(req)
  const found = await readAttributes(req.scope, channel, remoteId)
  if (!found) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.category_unknown")
  }
  if (found.attributes) {
    res.json(found)
    return
  }
  res.json({ ...found, attributes: await fetchAttributesOnce(req.scope, channel, remoteId) })
}
