import { validateAndTransformBody, validateAndTransformQuery } from "@medusajs/framework/http"
import { ResidencyAnswers } from "../../lib/international/residency"
import { RATE_LIMIT_PROFILES } from "../../lib/security/rate-limit"
import { AdminGetDashboardNoQuery } from "../admin/dashboard/validators"
import { rateLimit } from "./rate-limit"

// On the booking budget, per cart: a declaration goes with a dated cart's checkout
const residencyLimit = rateLimit(() => RATE_LIMIT_PROFILES.booking, {
  identity: (req) => req.params["id"],
})

/**
 * The buyer's citizenship and residence declaration (docs/24 D1-6): its
 * own route writes it (`qt_residency`, refused on the cart's routes), its
 * two answers and nothing else. Not behind a flag: with the shop's setting
 * off the cart asks nothing and a declaration is refused.
 */
export const RESIDENCY_ROUTES = [
  {
    matcher: "/store/carts/:id/residency",
    methods: ["POST" as const],
    middlewares: [residencyLimit, validateAndTransformBody(ResidencyAnswers)],
  },
  {
    matcher: "/store/carts/:id/residency",
    methods: ["GET" as const],
    middlewares: [residencyLimit, validateAndTransformQuery(AdminGetDashboardNoQuery, {})],
  },
]
