import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { validateAndTransformBody } from "@medusajs/framework/http"
import { ConflictError } from "../../lib/errors"
import { isMarketplaceOrder } from "../../workflows/marketplace/orders-channel"
import { AdminPostMarketplaceInvoice } from "../admin/orders/[id]/marketplace-packages/validators"
import { requireUserActor } from "./actor"

/**
 * T-P7a: a marketplace order's packages on its screen (their status, the
 * carrier, "Hazırlamaya başla", the invoice number, "Yeniden dene"),
 * people only; the writes are part of shipping (operations may, adr/0040).
 *
 * Medusa's own "create fulfillment" picks lines and quantities: on a
 * marketplace order it is refused, 409 `marketplaces.ship_whole_package`
 * (pazaryeri.md §5, no part shipments); our "Kargoya ver" packs the
 * package whole. Both doors: the order's (`POST /admin/orders/:id/
 * fulfillments`) and the bare one naming the order in its body (`POST
 * /admin/fulfillments`, review D4: a parcel outside the order's own
 * books). Their sub-routes (a parcel's shipment, delivery, label) pass.
 */

/** The path as asked, without its query; read without case as Express routes it (review O1). */
const pathOf = (req: MedusaRequest) => (req.originalUrl.split("?")[0] ?? "").toLowerCase()

/** `.../orders/:id/fulfillments` itself, not a parcel's sub-route. */
export const isOrderFulfillmentPath = (path: string): boolean =>
  /\/orders\/[^/]+\/fulfillments\/?$/i.test(path)

/** `/admin/fulfillments` itself. */
export const isBareFulfillmentPath = (path: string): boolean =>
  /^\/admin\/fulfillments\/?$/i.test(path)

async function refuseMedusaFulfillment(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  try {
    if (req.method !== "POST") {
      next()
      return
    }
    const path = pathOf(req)
    const named = (req.body as { order_id?: unknown } | undefined)?.order_id
    const orderId = isOrderFulfillmentPath(path)
      ? req.params["id"]
      : isBareFulfillmentPath(path) && typeof named === "string"
        ? named
        : undefined
    if (orderId && (await isMarketplaceOrder(req.scope, orderId))) {
      next(new ConflictError("marketplaces.ship_whole_package"))
      return
    }
    next()
  } catch (error) {
    next(error)
  }
}

export const MARKETPLACE_PACKAGE_ROUTES = [
  {
    matcher: "/admin/orders/:id/marketplace-packages",
    methods: ["GET" as const],
    middlewares: [requireUserActor],
  },
  {
    matcher: "/admin/orders/:id/marketplace-packages/picking",
    methods: ["POST" as const],
    middlewares: [requireUserActor],
  },
  {
    matcher: "/admin/orders/:id/marketplace-packages/invoice",
    methods: ["POST" as const],
    middlewares: [requireUserActor, validateAndTransformBody(AdminPostMarketplaceInvoice)],
  },
  {
    matcher: "/admin/orders/:id/marketplace-packages/retry",
    methods: ["POST" as const],
    middlewares: [requireUserActor],
  },
  // No `methods`: a method-scoped middleware may sort after the core route
  { matcher: "/admin/orders/:id/fulfillments", middlewares: [refuseMedusaFulfillment] },
  { matcher: "/admin/fulfillments", middlewares: [refuseMedusaFulfillment] },
]
