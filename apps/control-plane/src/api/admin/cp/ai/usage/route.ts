import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { fleetUsageOf } from "../../../../../lib/ai-credits/fleet-usage"
import type { GetAiFleetUsageType } from "../validators"

/**
 * GET /admin/cp/ai/usage?period=YYYY-MM&sort=…&order=…&filter=…&limit&offset
 * (owner; docs/23): every shop's AI credits for one Istanbul month, one
 * row per shop: credits charged, the providers' estimated cost, the margin
 * at the platform's credit value, its balance now, its month's grant and
 * the share used, top-ups bought, its last operation, a spike flag and an
 * informational post-paid figure. `filter`: `over_80` (80 % of the grant
 * or more used), `zero_balance` (nothing left: a sales lead), `spike`.
 * The platform's totals come first, before the filter. Money in
 * millionths of a US dollar.
 */
export async function GET(
  req: AuthenticatedMedusaRequest<unknown, GetAiFleetUsageType>,
  res: MedusaResponse
): Promise<void> {
  const { period, sort, order, filter, limit, offset } = req.validatedQuery
  const usage = await fleetUsageOf(
    req.scope,
    { period, sort, order, filter, limit, offset },
    new Date()
  )
  res.setHeader("Cache-Control", "no-store")
  res.json({ ...usage, limit, offset })
}
