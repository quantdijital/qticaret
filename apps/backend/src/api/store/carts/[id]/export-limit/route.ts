import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { cartExportLimit } from "../../../../../workflows/international/export-limit"

/**
 * GET /store/carts/:id/export-limit (docs/24 D2-5): whether this
 * storefront's foreign-currency cart is past micro-export's per-shipment
 * limits (30.000 €, 600 kg), worked out on the server from the cart's own
 * lines and the stored rates. A warning for the cart and checkout pages;
 * nothing is refused. `exceeded` false for a lira cart or with the shop's
 * "ETGB sınırı uyarısı" off.
 */
export async function GET(req: MedusaStoreRequest, res: MedusaResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store")
  res.json({
    export_limit: await cartExportLimit(
      req.scope,
      req.params["id"] ?? "",
      req.publishable_key_context.sales_channel_ids
    ),
  })
}
