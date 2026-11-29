import { validateAndTransformQuery } from "@medusajs/framework/http"
import { AdminGetDashboardNoQuery } from "../admin/dashboard/validators"
import { StoreGetPriceDisplay } from "../store/price-display/validators"

/** F4.3: how prices are shown in the storefront (ADR-0023); docs/24 D1-5: in which market. */
export const PRICING_ROUTES = [
  {
    matcher: "/store/price-display",
    methods: ["GET" as const],
    middlewares: [validateAndTransformQuery(StoreGetPriceDisplay, {})],
  },
  {
    // No query: one answer per shop, kept a minute by anyone on the way
    matcher: "/store/markets",
    methods: ["GET" as const],
    middlewares: [validateAndTransformQuery(AdminGetDashboardNoQuery, {})],
  },
]
