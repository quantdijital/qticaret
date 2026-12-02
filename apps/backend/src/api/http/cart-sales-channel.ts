import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ValidationError } from "../../lib/errors"

/**
 * A cart stays in the sales channels of the storefront's publishable key
 * (security review 2026-12-02): Medusa checks the key against a new
 * cart's `sales_channel_id` but not against an update's, which takes any
 * enabled channel. A marketplace's sales channel is what makes an order
 * a marketplace's (`isMarketplaceOrder`), so no storefront moves into it.
 */
export function refuseForeignSalesChannel(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  const wanted = (req.body as { sales_channel_id?: unknown } | undefined)?.sales_channel_id
  if (req.method !== "POST" || wanted === undefined || wanted === null) {
    next()
    return
  }
  const allowed = (req as { publishable_key_context?: { sales_channel_ids?: string[] } })
    .publishable_key_context?.sales_channel_ids
  next(
    typeof wanted === "string" && (allowed ?? []).includes(wanted)
      ? undefined
      : new ValidationError("cart.sales_channel_refused", { field: "sales_channel_id" })
  )
}
