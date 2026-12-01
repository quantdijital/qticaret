import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { listIssues } from "../../../../../workflows/marketplace/status"
import { staffRoleOf } from "../../../../http/staff-guard"
import { channelOf } from "../validators"
import type { AdminGetMarketplaceIssuesType } from "../validators"

/**
 * `GET /admin/marketplaces/:channel/issues` (standard §3, the Issues tab):
 * our code beside the marketplace's sentence as it came, first and last
 * seen, attempts; open ones unless `status=resolved|all`, narrowed by
 * `trigger` and `subject_type`; a listing's carries its product (the
 * panel's "Düzelt" link). A read-only member gets
 * the code and the counts, not the marketplace's sentence (security review
 * D4: it may name a product's or an order's details).
 */
export async function GET(
  req: MedusaRequest<unknown, AdminGetMarketplaceIssuesType>,
  res: MedusaResponse
): Promise<void> {
  const { status, trigger, subject_type, limit, offset } = req.validatedQuery
  const { issues, count } = await listIssues(req.scope, channelOf(req), {
    status,
    trigger,
    subject_type,
    limit,
    offset,
  })
  const plain = (await staffRoleOf(req)) === "readonly"
  res.json({
    issues: plain ? issues.map((issue) => ({ ...issue, text: null })) : issues,
    count,
    limit,
    offset,
  })
}
