import { authenticate, validateAndTransformBody } from "@medusajs/framework/http"
import type { AuthenticatedMedusaRequest, MedusaRequest } from "@medusajs/framework/http"
import { STAFF_APP_HANDOFF_PATH, staffAppHandoffRequestSchema } from "@qticaret/types/control-plane"
import { sessionOfRefreshToken } from "../../lib/staff/app-session/tokens"
import { RATE_LIMIT_PROFILES } from "../../lib/security/rate-limit"
import { AuthPostAppRefresh, AuthPostAppSession } from "../auth/app-session/validators"
import { skipMfaChallengeWhenOff } from "./mfa-off-login"
import { rateLimit } from "./rate-limit"
import { exchangeOnce, requireStaffStanding } from "./staff-app-exchange"
import { guardAppSession, requireAppToken, requireSignInToken } from "./staff-app-session"
import { closeStaffTokenRefresh } from "./staff-token-refresh"

const memberOf = (req: MedusaRequest) =>
  (req as Partial<AuthenticatedMedusaRequest>).auth_context?.actor_id

// Counted per session the token names and per address (security review of PR #735, D3): a
// session id is no secret (it is in the token), so a count of its own from any address would
// let anyone who saw it lock the app out of refreshing. A malformed token counts nowhere:
// the area-wide `/auth/*` limit per address still does
const sessionOfBody = (req: MedusaRequest) => {
  const token = (req.body as { refresh_token?: unknown } | undefined)?.refresh_token
  return typeof token === "string" ? (sessionOfRefreshToken(token) ?? undefined) : undefined
}

const SMALL_JSON = { sizeLimit: 4 * 1024 }

/**
 * The staff app's sign-in (adr/0094 Ek 2026-12-11 §3). Two-part paths on
 * purpose: a three-part `/auth/app/...` would meet Medusa's
 * `/auth/:actor_type/:auth_provider` middlewares. Bodies are small JSON.
 * Every `/auth/*` request naming an app session meets the session guard
 * (`guardAppSession`), Medusa's 2FA, step-up and MFA routes included; on
 * `/admin/*` it runs in the area chain (middlewares.ts), before the role layer.
 */
export const STAFF_APP_ROUTES = [
  { matcher: "/auth/*", middlewares: [guardAppSession] },
  {
    matcher: "/auth/app-session",
    methods: ["POST" as const],
    bodyParser: SMALL_JSON,
    middlewares: [
      // Medusa's own check: a valid user token, with its 2FA code when the member has 2FA
      authenticate("user", ["bearer"]),
      requireSignInToken,
      // Its login still there, signed in after the last password change, still on the team
      requireStaffStanding,
      rateLimit(() => RATE_LIMIT_PROFILES.staff_app_session, { identity: memberOf }),
      validateAndTransformBody(AuthPostAppSession),
      // Last: a request refused above does not use the sign-in token up
      exchangeOnce(),
    ],
  },
  {
    matcher: "/auth/app-session",
    methods: ["DELETE" as const],
    middlewares: [
      authenticate("user", ["bearer"]),
      // No body is read
      requireAppToken,
    ],
  },
  {
    // After `guardAppSession`: an app token is answered `staff_app.route_closed` there first
    matcher: "/auth/token/refresh",
    methods: ["POST" as const],
    middlewares: [closeStaffTokenRefresh],
  },
  {
    // adr/0094 Ek 2026-12-11b: the one-step sign-in's handoff, redeemed once for Medusa's own
    // sign-in answer; with ADMIN_MFA=off locally that answer is turned plain as emailpass's is
    matcher: STAFF_APP_HANDOFF_PATH,
    methods: ["POST" as const],
    bodyParser: SMALL_JSON,
    middlewares: [
      rateLimit(() => RATE_LIMIT_PROFILES.staff_app_handoff),
      validateAndTransformBody(staffAppHandoffRequestSchema),
      skipMfaChallengeWhenOff,
    ],
  },
  {
    matcher: "/auth/app-refresh",
    methods: ["POST" as const],
    bodyParser: SMALL_JSON,
    middlewares: [
      rateLimit(() => RATE_LIMIT_PROFILES.staff_app_refresh, { identity: sessionOfBody }),
      validateAndTransformBody(AuthPostAppRefresh),
    ],
  },
]
