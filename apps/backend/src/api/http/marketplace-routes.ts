import type {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { validateAndTransformBody, validateAndTransformQuery } from "@medusajs/framework/http"
import { RATE_LIMIT_PROFILES } from "../../lib/security/rate-limit"
import { MARKETPLACES_TRENDYOL } from "../../modules/platform-settings/features"
import {
  AdminGetTrendyolCategories,
  AdminPostTrendyolMapping,
} from "../admin/marketplaces/trendyol/validators"
import { requireUserActor } from "./actor"
import { rateLimit } from "./rate-limit"
import { requireFeature } from "./require-feature"

/**
 * A refresh the panel asks for reads the whole tree and the mapped
 * categories' attributes, and a leaf's attributes are read once on a
 * write (`POST .../attributes`): a small budget per staff member for both,
 * as the providers' checks have. The client's own bucket keeps Trendyol's
 * limits.
 */
const trendyolCalls = rateLimit(() => RATE_LIMIT_PROFILES.provider_check, {
  identity: (req) => (req as Partial<AuthenticatedMedusaRequest>).auth_context?.actor_id,
})

type Middleware = (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => unknown

const gated = (...middlewares: Middleware[]): Middleware[] => [
  requireFeature(MARKETPLACES_TRENDYOL),
  requireUserActor,
  ...middlewares,
]

/**
 * adr/0092 (P2): the Trendyol category cache and our categories' mappings,
 * behind `marketplaces.trendyol` (first: a shop without it sees no route),
 * for people only. Writes are the owner's and admin's (adr/0040: refused
 * to `operations` by default).
 */
export const MARKETPLACE_ROUTES = [
  { matcher: "/admin/marketplaces/trendyol", methods: ["GET" as const], middlewares: gated() },
  {
    matcher: "/admin/marketplaces/trendyol/catalog/refresh",
    methods: ["POST" as const],
    middlewares: gated(trendyolCalls),
  },
  {
    matcher: "/admin/marketplaces/trendyol/categories",
    methods: ["GET" as const],
    middlewares: gated(validateAndTransformQuery(AdminGetTrendyolCategories, {})),
  },
  {
    matcher: "/admin/marketplaces/trendyol/categories/:remote_id/attributes",
    methods: ["GET" as const],
    middlewares: gated(),
  },
  // Security review O1: the read asks only the cache; Trendyol is asked here
  {
    matcher: "/admin/marketplaces/trendyol/categories/:remote_id/attributes",
    methods: ["POST" as const],
    middlewares: gated(trendyolCalls),
  },
  {
    matcher: "/admin/marketplaces/trendyol/mappings",
    methods: ["GET" as const],
    middlewares: gated(),
  },
  {
    matcher: "/admin/marketplaces/trendyol/mappings/:category_id",
    methods: ["POST" as const],
    middlewares: gated(validateAndTransformBody(AdminPostTrendyolMapping)),
  },
  {
    matcher: "/admin/marketplaces/trendyol/mappings/:category_id",
    methods: ["DELETE" as const],
    middlewares: gated(),
  },
]
