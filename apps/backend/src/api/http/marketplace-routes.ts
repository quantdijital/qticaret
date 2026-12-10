import type {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { validateAndTransformBody, validateAndTransformQuery } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { CHANNELS } from "../../lib/marketplaces/channels"
import { marketplaceChannelSchema } from "../../lib/marketplaces/types"
import { RATE_LIMIT_PROFILES } from "../../lib/security/rate-limit"
import { CATALOG_ADAPTERS } from "../../workflows/marketplace/adapters"
import {
  AdminGetMarketplaceCategories,
  AdminGetMarketplaceIssues,
  AdminPostChannelPause,
  AdminPostChannelResume,
  AdminPostMarketplaceMapping,
} from "../admin/marketplaces/[channel]/validators"
import {
  AdminGetMarketplaceClaims,
  AdminPostClaimDecision,
} from "../admin/marketplaces/[channel]/claims/validators"
import { requireUserActor } from "./actor"
import { financeRoutes } from "./marketplace-finance-routes"
import { importRoutes } from "./marketplace-import-routes"
import { listingRoutes } from "./marketplace-listing-routes"
import { rateLimit } from "./rate-limit"
import { answerAsMissing, requireFeature } from "./require-feature"

/**
 * A refresh the panel asks for reads the whole tree and the mapped
 * categories' attributes, and a leaf's attributes are read once on a
 * write (`POST .../attributes`): a small budget per staff member for both,
 * as the providers' checks have. The client's own bucket keeps the
 * marketplace's limits.
 */
const marketplaceCalls = rateLimit(() => RATE_LIMIT_PROFILES.provider_check, {
  identity: (req) => (req as Partial<AuthenticatedMedusaRequest>).auth_context?.actor_id,
})

type Middleware = (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => unknown

/** Each channel's platform flag gate, made once (`requireFeature` checks the key as it is made). */
const FEATURE_GATES = new Map(
  Object.entries(CHANNELS).map(([channel, { flag }]) => [channel, requireFeature(flag)])
)

/**
 * The path's channel first: a name the platform does not know answers as
 * a missing route, and so does a known one whose platform flag
 * (`marketplaces.<channel>`, sold per shop) is off. On, a channel without
 * a catalogue adapter yet is 404 `marketplaces.not_supported`.
 */
export async function requireChannel(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
): Promise<void> {
  const parsed = marketplaceChannelSchema.safeParse(req.params["channel"])
  const gate = parsed.success ? FEATURE_GATES.get(parsed.data) : undefined
  if (!parsed.success || !gate) {
    answerAsMissing(req, res, "marketplace_channel_unknown")
    return
  }
  const channel = parsed.data
  await gate(req, res, (error?: unknown) => {
    if (error !== undefined) {
      next(error)
      return
    }
    if (!CATALOG_ADAPTERS[channel]) {
      next(new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.not_supported"))
      return
    }
    next()
  })
}

const gated = (...middlewares: Middleware[]): Middleware[] => [
  requireChannel,
  requireUserActor,
  ...middlewares,
]

const ROOT = "/admin/marketplaces/:channel"

/**
 * adr/0092 (P2): a channel's category cache and our categories' mappings,
 * behind the channel's flag (first: a shop without it sees no route), for
 * people only. Writes are the owner's and admin's (adr/0040: refused to
 * `operations` by default).
 */
export const MARKETPLACE_ROUTES = [
  { matcher: ROOT, methods: ["GET" as const], middlewares: gated() },
  // Standard §3: the state and sync line, the Issues tab
  { matcher: `${ROOT}/status`, methods: ["GET" as const], middlewares: gated() },
  {
    matcher: `${ROOT}/issues`,
    methods: ["GET" as const],
    middlewares: gated(validateAndTransformQuery(AdminGetMarketplaceIssues, {})),
  },
  // The shop's own pause and its end (adr/0092 §7): owner and admin, as every write here
  {
    matcher: `${ROOT}/pause`,
    methods: ["POST" as const],
    middlewares: gated(validateAndTransformBody(AdminPostChannelPause)),
  },
  {
    matcher: `${ROOT}/resume`,
    methods: ["POST" as const],
    middlewares: gated(validateAndTransformBody(AdminPostChannelResume)),
  },
  {
    matcher: `${ROOT}/catalog/refresh`,
    methods: ["POST" as const],
    middlewares: gated(marketplaceCalls),
  },
  {
    matcher: `${ROOT}/categories`,
    methods: ["GET" as const],
    middlewares: gated(validateAndTransformQuery(AdminGetMarketplaceCategories, {})),
  },
  {
    matcher: `${ROOT}/categories/:remote_id/attributes`,
    methods: ["GET" as const],
    middlewares: gated(),
  },
  // Security review O1: the read asks only the cache; the marketplace is asked here
  {
    matcher: `${ROOT}/categories/:remote_id/attributes`,
    methods: ["POST" as const],
    middlewares: gated(marketplaceCalls),
  },
  {
    matcher: `${ROOT}/mappings`,
    methods: ["GET" as const],
    middlewares: gated(),
  },
  {
    matcher: `${ROOT}/mappings/:category_id`,
    methods: ["POST" as const],
    middlewares: gated(validateAndTransformBody(AdminPostMarketplaceMapping)),
  },
  {
    matcher: `${ROOT}/mappings/:category_id`,
    methods: ["DELETE" as const],
    middlewares: gated(),
  },
  // T-P8: the Returns tab; a decision is operations' too (as a return request's, adr/0040)
  {
    matcher: `${ROOT}/claims`,
    methods: ["GET" as const],
    middlewares: gated(validateAndTransformQuery(AdminGetMarketplaceClaims, {})),
  },
  {
    matcher: `${ROOT}/claims/reasons`,
    methods: ["GET" as const],
    middlewares: gated(marketplaceCalls),
  },
  {
    matcher: `${ROOT}/claims/:id/decide`,
    methods: ["POST" as const],
    middlewares: gated(validateAndTransformBody(AdminPostClaimDecision)),
  },
  ...listingRoutes(requireChannel),
  ...financeRoutes(requireChannel),
  ...importRoutes(requireChannel),
]
