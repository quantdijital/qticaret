import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  listItems,
  updateDecisions,
} from "../../../../../../../workflows/marketplace/imports/decisions"
import type {
  AdminGetImportItemsType,
  AdminPostImportDecisionType,
} from "../../../import-validators"
import { channelOf } from "../../../validators"

/** `GET /admin/marketplaces/:channel/imports/:run_id/items`: the run's items, filtered and searched. */
export async function GET(
  req: AuthenticatedMedusaRequest<unknown, AdminGetImportItemsType>,
  res: MedusaResponse
): Promise<void> {
  const query = req.validatedQuery as AdminGetImportItemsType
  const { items, count } = await listItems(req.scope, channelOf(req), req.params["run_id"] ?? "", {
    limit: query.limit,
    offset: query.offset,
    ...(query.decision ? { decision: query.decision } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.action ? { action: query.action } : {}),
    ...(query.warning ? { warning: query.warning } : {}),
    ...(query.q ? { q: query.q } : {}),
  })
  res.json({ items, count, limit: query.limit, offset: query.offset })
}

/**
 * `POST /admin/marketplaces/:channel/imports/:run_id/items`: the shop's
 * choice for items in bulk (import, link, skip; a conflict solved by
 * naming the product). Nothing is written to the catalogue here.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostImportDecisionType>,
  res: MedusaResponse
): Promise<void> {
  const body = req.validatedBody
  res.json(
    await updateDecisions(req.scope, channelOf(req), req.params["run_id"] ?? "", {
      ids: body.ids,
      action: body.action,
      ...(body.target_product_id === undefined
        ? {}
        : { target_product_id: body.target_product_id }),
    })
  )
}
