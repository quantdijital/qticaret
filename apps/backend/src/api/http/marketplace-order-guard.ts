import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ConflictError } from "../../lib/errors"
import { orderOfPayment } from "../../workflows/gift-cards/issue-and-send"
import { isMarketplaceOrder } from "../../workflows/marketplace/orders-channel"
import { RETURN_REQUESTS_MODULE } from "../../modules/return-requests"
import type ReturnRequestsModuleService from "../../modules/return-requests/service"

/**
 * A marketplace order's money is the marketplace's (adr/0092 §2): its
 * payment is only a record that the marketplace collected. A refund, a
 * cancel, a claim, an exchange or a return made on it here would write
 * "refunded" with no money moving and send it to the books, so they are
 * refused, 409 `marketplaces.order_managed` (PR #644 review O7). Its
 * cancels and returns come from the marketplace (T-P6, T-P7b).
 */

type Where = "order_param" | "payment_param" | "body_order" | "return_request_param"

async function orderIdOf(req: MedusaRequest, where: Where): Promise<string | null> {
  if (where === "order_param") {
    return req.params["id"] ?? null
  }
  if (where === "payment_param") {
    const id = req.params["id"]
    return id ? orderOfPayment(req.scope, id) : null
  }
  if (where === "return_request_param") {
    const id = req.params["id"]
    if (!id) {
      return null
    }
    const [request] = await req.scope
      .resolve<ReturnRequestsModuleService>(RETURN_REQUESTS_MODULE)
      .listReturnRequests({ id }, { select: ["order_id"], take: 1 })
    return request?.order_id ?? null
  }
  if (req.method !== "POST") {
    return null
  }
  const orderId = (req.body as { order_id?: unknown } | undefined)?.order_id
  return typeof orderId === "string" && orderId !== "" ? orderId : null
}

export const refuseMarketplaceOrder = (where: Where) =>
  async function refuseMarketplaceOrderGuard(
    req: MedusaRequest,
    _res: MedusaResponse,
    next: MedusaNextFunction
  ) {
    try {
      const orderId = await orderIdOf(req, where)
      if (orderId && (await isMarketplaceOrder(req.scope, orderId))) {
        next(new ConflictError("marketplaces.order_managed"))
        return
      }
      next()
    } catch (error) {
      next(error)
    }
  }

/** Medusa's own routes that would take an order's money back or change it; ours guard in place. */
export const MARKETPLACE_ORDER_ROUTES = [
  // No `methods`: a method-scoped middleware may sort after the core route; GETs pass
  { matcher: "/admin/claims", middlewares: [refuseMarketplaceOrder("body_order")] },
  { matcher: "/admin/exchanges", middlewares: [refuseMarketplaceOrder("body_order")] },
  { matcher: "/admin/returns", middlewares: [refuseMarketplaceOrder("body_order")] },
  { matcher: "/admin/order-edits", middlewares: [refuseMarketplaceOrder("body_order")] },
  // Store credit given on the order: money the marketplace never moved (delta D9)
  {
    matcher: "/admin/orders/:id/credit-lines",
    middlewares: [refuseMarketplaceOrder("order_param")],
  },
]
