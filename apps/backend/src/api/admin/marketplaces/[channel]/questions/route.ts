import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { listQuestions } from "../../../../../workflows/marketplace/questions-reads"
import type { AdminGetMarketplaceQuestionsType } from "../finance-validators"
import { channelOf } from "../validators"

/**
 * `GET /admin/marketplaces/:channel/questions` (the Sorular tab,
 * entegrator-ozellikleri.md §7.1): the channel's customer questions a page
 * at a time, the open ones oldest first; never on the storefront.
 */
export async function GET(
  req: MedusaRequest<unknown, AdminGetMarketplaceQuestionsType>,
  res: MedusaResponse
): Promise<void> {
  const { filter, q, limit, offset } = req.validatedQuery
  const page = await listQuestions(req.scope, channelOf(req), {
    filter,
    ...(q ? { q } : {}),
    limit,
    offset,
  })
  res.json({ ...page, limit, offset })
}
