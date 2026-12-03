import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { resolveStock } from "../../../../../../../workflows/marketplace/imports/stock-resolve"
import type { AdminPostImportStockType } from "../../../import-validators"
import { channelOf } from "../../../validators"

/**
 * `POST /admin/marketplaces/:channel/imports/:run_id/stock`: the shop's
 * choice for items whose listings wait for stock (`stock_mismatch`):
 * `marketplace` writes the marketplace's number to our warehouse, `ours`
 * sends ours as it is; the listings go live either way. Audited.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostImportStockType>,
  res: MedusaResponse
): Promise<void> {
  const body = req.validatedBody
  res.json(
    await resolveStock(
      req.scope,
      channelOf(req),
      req.params["run_id"] ?? "",
      { item_ids: body.item_ids, use: body.use },
      req.auth_context.actor_id || null
    )
  )
}
