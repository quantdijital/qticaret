import { validateAndTransformBody, validateAndTransformQuery } from "@medusajs/framework/http"
import type { defineMiddlewares } from "@medusajs/framework/http"
import {
  GetMailboxOrders,
  PostMailboxOrderCancel,
  PostMailboxOrderPaid,
} from "../admin/cp/mailbox-orders/validators"

type MiddlewareConfig = Extract<Parameters<typeof defineMiddlewares>[0], { routes?: unknown }>
type MiddlewareRoute = NonNullable<MiddlewareConfig["routes"]>[number]

const M = "/admin/cp/mailbox-orders"

/** docs/27 M7: the staff's requests for more mailboxes, each body and query strict. */
export const MAILBOX_ROUTE_MIDDLEWARES: MiddlewareRoute[] = [
  { matcher: M, methods: ["GET"], middlewares: [validateAndTransformQuery(GetMailboxOrders, {})] },
  {
    matcher: `${M}/:id/paid`,
    methods: ["POST"],
    middlewares: [validateAndTransformBody(PostMailboxOrderPaid)],
  },
  {
    matcher: `${M}/:id/cancel`,
    methods: ["POST"],
    middlewares: [validateAndTransformBody(PostMailboxOrderCancel)],
  },
]
