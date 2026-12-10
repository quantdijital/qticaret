import { authenticate, validateAndTransformQuery } from "@medusajs/framework/http"
import { AdminGetLegacyOrder, AdminGetLegacyOrders } from "../admin/legacy-orders/validators"
import { GetLegacyOrder, GetLegacyOrders } from "../store/customers/me/legacy-orders/validators"
import { requireUserActor } from "./actor"

// The session's customer only: no customer id or e-mail is ever read from the request
const signedIn = () => authenticate("customer", ["session", "bearer"])

/**
 * Orders from the shop's old platform, read only (adr/0042 §4). Store: the
 * signed-in customer's own, behind an explicit authenticate (closed
 * whatever core's `/me` matchers do), counted by the Store API's own limit
 * (`/store/*`, `storeProfileOf`) as every account read is. Panel: staff
 * users only, as the team's note on a customer (the detail holds the
 * shop's own notes); the role layer (`guardStaffRoles`) lets every role
 * that reads customers and orders through, and nobody without a role.
 */
export const LEGACY_ORDER_ROUTES = [
  {
    matcher: "/store/customers/me/legacy-orders",
    methods: ["GET" as const],
    middlewares: [signedIn(), validateAndTransformQuery(GetLegacyOrders, {})],
  },
  {
    matcher: "/store/customers/me/legacy-orders/:id",
    methods: ["GET" as const],
    middlewares: [signedIn(), validateAndTransformQuery(GetLegacyOrder, {})],
  },
  {
    matcher: "/admin/customers/:id/legacy-orders",
    methods: ["GET" as const],
    middlewares: [requireUserActor, validateAndTransformQuery(GetLegacyOrders, {})],
  },
  {
    matcher: "/admin/customers/:id/legacy-orders/:order_id",
    methods: ["GET" as const],
    middlewares: [requireUserActor, validateAndTransformQuery(GetLegacyOrder, {})],
  },
  // The whole archive (Siparişler > Önceki platform): the same staff, the same view
  {
    matcher: "/admin/legacy-orders",
    methods: ["GET" as const],
    middlewares: [requireUserActor, validateAndTransformQuery(AdminGetLegacyOrders, {})],
  },
  {
    matcher: "/admin/legacy-orders/:id",
    methods: ["GET" as const],
    middlewares: [requireUserActor, validateAndTransformQuery(AdminGetLegacyOrder, {})],
  },
]
