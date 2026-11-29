import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { varyOnPublishableKey } from "../../../lib/http/vary"
import { storeMarkets } from "../../../workflows/international/markets"

/**
 * GET /store/markets (docs/24 D1-5, K12): each storefront language's
 * region and currency. Turkish is always the lira region; `/en` is the
 * international one only while the shop sells abroad. The storefront
 * makes carts and asks prices by it; the prices stay the server's.
 * Kept a minute (by anyone on the way, and in process: `storeMarkets`):
 * a setting turned off shows within it, and a cart made
 * meanwhile is refused by the region gate (`assertRegionSellable`).
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const markets = await storeMarkets(req.scope)
  res.setHeader("Cache-Control", "public, max-age=60")
  varyOnPublishableKey(res)
  res.json({ markets })
}
