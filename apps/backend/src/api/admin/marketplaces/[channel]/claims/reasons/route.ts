import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { DEFAULT_MARKET } from "../../../../../../lib/marketplaces/types"
import { openAdapter } from "../../../../../../workflows/marketplace/adapters"
import { channelOf } from "../../validators"

/**
 * `GET /admin/marketplaces/:channel/claims/reasons` (T-P8): the
 * marketplace's own rejection reasons, for the reject dialog (a rejection
 * names one of them, not ours). A short read like a category's
 * attributes: through the shared bucket and a per-member budget.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const adapter = await openAdapter(req.scope, channelOf(req))
  const reasons = adapter.claimRejectReasons
    ? await adapter.claimRejectReasons({ market: DEFAULT_MARKET })
    : []
  res.setHeader("Cache-Control", "no-store")
  res.json({ reasons })
}
