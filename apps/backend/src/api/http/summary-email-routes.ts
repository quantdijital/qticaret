import { validateAndTransformBody, validateAndTransformQuery } from "@medusajs/framework/http"
import type { AuthenticatedMedusaRequest, MedusaRequest } from "@medusajs/framework/http"
import { RATE_LIMIT_PROFILES } from "../../lib/security/rate-limit"
import { AdminGetDashboardNoQuery } from "../admin/dashboard/validators"
import {
  AdminPostMySummaryEmail,
  AdminPostMySummaryEmailTest,
} from "../admin/staff/me/summary-email/validators"
import { requireUserActor } from "./actor"
import { rateLimit } from "./rate-limit"

const callerOf = (req: MedusaRequest) =>
  (req as Partial<AuthenticatedMedusaRequest>).auth_context?.actor_id

// Each sample reads the shop's numbers and sends a mail: a few per member, from any address
const sampleLimit = rateLimit(() => RATE_LIMIT_PROFILES.summary_sample, { identity: callerOf })
// The mail's way out shares the token links' budget (email-link-routes.ts)
const linkLimit = rateLimit(() => RATE_LIMIT_PROFILES.webhook)

/**
 * The summary e-mail (Özet e-postası): a member's own switch and a sample
 * to themselves (lib/staff `OWN`: the handlers act on the caller alone),
 * and the mail's signed one-click way out, opened by anyone holding it.
 */
export const SUMMARY_EMAIL_ROUTES = [
  {
    matcher: "/admin/staff/me/summary-email",
    methods: ["GET" as const],
    middlewares: [requireUserActor, validateAndTransformQuery(AdminGetDashboardNoQuery, {})],
  },
  {
    matcher: "/admin/staff/me/summary-email",
    methods: ["POST" as const],
    middlewares: [requireUserActor, validateAndTransformBody(AdminPostMySummaryEmail)],
  },
  {
    matcher: "/admin/staff/me/summary-email/test",
    methods: ["POST" as const],
    middlewares: [
      requireUserActor,
      sampleLimit,
      validateAndTransformBody(AdminPostMySummaryEmailTest),
    ],
  },
  { matcher: "/summary-email/off", middlewares: [linkLimit] },
]
