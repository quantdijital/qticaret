import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { validateAndTransformBody } from "@medusajs/framework/http"
import { ConflictError } from "../../lib/errors"
import { isMarketplaceOrder } from "../../workflows/marketplace/orders-channel"
import { AdminPostMarketplaceInvoice } from "../admin/orders/[id]/marketplace-packages/validators"
import { requireUserActor } from "./actor"

/**
 * T-P7a: a marketplace order's packages on its screen (their status, the
 * carrier, "Hazırlamaya başla", the invoice number), people only; the
 * writes are part of shipping (operations may, adr/0040).
 *
 * Medusa's own "create fulfillment" (`POST /admin/orders/:id/fulfillments`)
 * picks lines and quantities: on a marketplace order it is refused, 409
 * `marketplaces.ship_whole_package` (pazaryeri.md §5, no part shipments);
 * our "Kargoya ver" packs the package whole. Its sub-routes (a parcel's
 * shipment, delivery, label) pass.
 */
async function refuseMedusaFulfillment(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  try {
    const orderId = req.params["id"]
    // The full path: under the matcher `req.path` is the part after it
    const own = /\/fulfillments\/?$/.test(req.originalUrl.split("?")[0] ?? "")
    if (req.method === "POST" && own && orderId && (await isMarketplaceOrder(req.scope, orderId))) {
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
  // No `methods`: a method-scoped middleware may sort after the core route
  { matcher: "/admin/orders/:id/fulfillments", middlewares: [refuseMedusaFulfillment] },
]
