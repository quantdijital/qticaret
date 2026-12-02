import type {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { validateAndTransformBody, validateAndTransformQuery } from "@medusajs/framework/http"
import { RATE_LIMIT_PROFILES } from "../../lib/security/rate-limit"
import {
  AdminGetMarketplaceQuestions,
  AdminGetMarketplaceSettlements,
  AdminPostQuestionAnswer,
} from "../admin/marketplaces/[channel]/finance-validators"
import { requireUserActor } from "./actor"
import { rateLimit } from "./rate-limit"

type Middleware = (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => unknown

/** An answer and a refresh call the marketplace in the request: the providers' check budget. */
const marketplaceCalls = rateLimit(() => RATE_LIMIT_PROFILES.provider_check, {
  identity: (req) => (req as Partial<AuthenticatedMedusaRequest>).auth_context?.actor_id,
})

const ROOT = "/admin/marketplaces/:channel"

/**
 * T-P9's routes (entegrator-ozellikleri.md §7.1): the customer questions
 * and the settlement statement, behind the channel's gate. Every role with
 * the panel reads; answering, erasing and refreshing are the owner's and
 * admin's (adr/0040: refused to `operations` by default).
 */
export function financeRoutes(requireChannel: Middleware) {
  const gated = (...middlewares: Middleware[]): Middleware[] => [
    requireChannel,
    requireUserActor,
    ...middlewares,
  ]
  return [
    {
      matcher: `${ROOT}/questions`,
      methods: ["GET" as const],
      middlewares: gated(validateAndTransformQuery(AdminGetMarketplaceQuestions, {})),
    },
    {
      matcher: `${ROOT}/questions/:id/answer`,
      methods: ["POST" as const],
      middlewares: gated(marketplaceCalls, validateAndTransformBody(AdminPostQuestionAnswer)),
    },
    { matcher: `${ROOT}/questions/:id`, methods: ["DELETE" as const], middlewares: gated() },
    {
      matcher: `${ROOT}/settlements`,
      methods: ["GET" as const],
      middlewares: gated(validateAndTransformQuery(AdminGetMarketplaceSettlements, {})),
    },
    {
      matcher: `${ROOT}/settlements/refresh`,
      methods: ["POST" as const],
      middlewares: gated(marketplaceCalls),
    },
  ]
}
