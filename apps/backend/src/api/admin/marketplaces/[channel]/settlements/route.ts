import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { settlementPeriod } from "../../../../../workflows/marketplace/settlements-reads"
import { settlementPeriodOf } from "../finance-validators"
import type { AdminGetMarketplaceSettlementsType } from "../finance-validators"
import { channelOf } from "../validators"

/**
 * `GET /admin/marketplaces/:channel/settlements` (the Hakediş tab,
 * entegrator-ozellikleri.md §7.1): a period's totals and its orders from
 * the stored statement, kuruş; read only, never our books.
 */
export async function GET(
  req: MedusaRequest<unknown, AdminGetMarketplaceSettlementsType>,
  res: MedusaResponse
): Promise<void> {
  const period = settlementPeriodOf(req.validatedQuery)
  const answer = await settlementPeriod(req.scope, channelOf(req), period)
  res.json({ ...answer, from: period.from.toISOString(), to: period.to.toISOString() })
}
