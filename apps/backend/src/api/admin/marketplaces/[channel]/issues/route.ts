import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { listIssues } from "../../../../../workflows/marketplace/status"
import { channelOf } from "../validators"
import type { AdminGetMarketplaceIssuesType } from "../validators"

/**
 * `GET /admin/marketplaces/:channel/issues` (standard §3, the Issues tab):
 * our code beside the marketplace's sentence as it came, first and last
 * seen, attempts; open ones unless `status=all`.
 */
export async function GET(
  req: MedusaRequest<unknown, AdminGetMarketplaceIssuesType>,
  res: MedusaResponse
): Promise<void> {
  const { status, limit, offset } = req.validatedQuery
  const { issues, count } = await listIssues(req.scope, channelOf(req), {
    open: status === "open",
    limit,
    offset,
  })
  res.json({ issues, count, limit, offset })
}
