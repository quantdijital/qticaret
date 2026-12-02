import type {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { validateAndTransformBody, validateAndTransformQuery } from "@medusajs/framework/http"
import { RATE_LIMIT_PROFILES } from "../../lib/security/rate-limit"
import {
  AdminGetListingStates,
  AdminGetMarketplaceProducts,
  AdminGetRemoteBrands,
  AdminPostBrandMap,
  AdminPostCategoryOverride,
  AdminPostIssueRetry,
  AdminPostListingSettings,
  AdminPostListings,
  AdminPostPriceOverride,
} from "../admin/marketplaces/[channel]/listing-validators"
import { requireUserActor } from "./actor"
import { rateLimit } from "./rate-limit"

type Middleware = (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => unknown

/** The marketplace is read in the request here (brand search): the providers' check budget. */
const marketplaceCalls = rateLimit(() => RATE_LIMIT_PROFILES.provider_check, {
  identity: (req) => (req as Partial<AuthenticatedMedusaRequest>).auth_context?.actor_id,
})

const ROOT = "/admin/marketplaces/:channel"

/**
 * T-P3's listing routes, behind the channel's gate as the catalogue's
 * (`requireChannel`, given by `marketplace-routes.ts`). Writes are the
 * owner's and admin's (adr/0040: refused to `operations` by default).
 */
export function listingRoutes(requireChannel: Middleware) {
  const gated = (...middlewares: Middleware[]): Middleware[] => [
    requireChannel,
    requireUserActor,
    ...middlewares,
  ]
  return [
    {
      matcher: `${ROOT}/products`,
      methods: ["GET" as const],
      middlewares: gated(validateAndTransformQuery(AdminGetMarketplaceProducts, {})),
    },
    {
      matcher: `${ROOT}/products/:product_id/category`,
      methods: ["POST" as const],
      middlewares: gated(validateAndTransformBody(AdminPostCategoryOverride)),
    },
    {
      matcher: `${ROOT}/products/:product_id/listings`,
      methods: ["GET" as const],
      middlewares: gated(),
    },
    {
      matcher: `${ROOT}/listings`,
      methods: ["POST" as const],
      middlewares: gated(validateAndTransformBody(AdminPostListings)),
    },
    { matcher: `${ROOT}/listings/match`, methods: ["POST" as const], middlewares: gated() },
    {
      matcher: `${ROOT}/listings/states`,
      methods: ["GET" as const],
      middlewares: gated(validateAndTransformQuery(AdminGetListingStates, {})),
    },
    {
      matcher: `${ROOT}/listings/:variant_id/price-override`,
      methods: ["POST" as const],
      middlewares: gated(validateAndTransformBody(AdminPostPriceOverride)),
    },
    { matcher: `${ROOT}/listing-settings`, methods: ["GET" as const], middlewares: gated() },
    {
      matcher: `${ROOT}/listing-settings`,
      methods: ["POST" as const],
      middlewares: gated(validateAndTransformBody(AdminPostListingSettings)),
    },
    { matcher: `${ROOT}/brands`, methods: ["GET" as const], middlewares: gated() },
    {
      matcher: `${ROOT}/brands/:brand_id`,
      methods: ["POST" as const],
      middlewares: gated(validateAndTransformBody(AdminPostBrandMap)),
    },
    {
      matcher: `${ROOT}/remote-brands`,
      methods: ["GET" as const],
      middlewares: gated(marketplaceCalls, validateAndTransformQuery(AdminGetRemoteBrands, {})),
    },
    {
      matcher: `${ROOT}/issues/retry`,
      methods: ["POST" as const],
      middlewares: gated(validateAndTransformBody(AdminPostIssueRetry)),
    },
  ]
}
