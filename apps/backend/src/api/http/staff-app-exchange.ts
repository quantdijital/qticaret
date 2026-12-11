import { createHash } from "node:crypto"
import type {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import type { RateLimitStore } from "../../lib/security/rate-limit"
import { SIGN_IN_TOKEN_MAX_AGE_SECONDS } from "../../lib/staff/app-session/tokens"
import { bearerTokenOf } from "./bearer"
import { sharedRateLimitStore } from "./rate-limit"
import { rejectRequest } from "./reject"
import { staffStanding } from "./staff-app-standing"

/**
 * `POST /auth/app-session`'s checks after Medusa's authentication and
 * `requireSignInToken` (adr/0094 Ek 2026-12-11 §3; security review of PR
 * #735, D1 and D2): the sign-in still stands, and each sign-in token is
 * exchanged once. Every refusal is the same 401 `staff_app.sign_in_required`.
 */

const refuse = (req: MedusaRequest, res: MedusaResponse, reason: string) => {
  rejectRequest(
    req,
    res,
    401,
    { type: "unauthorized", message: "staff_app.sign_in_required" },
    reason
  )
}

type Auth = AuthenticatedMedusaRequest["auth_context"] & { iat?: unknown }

/**
 * The token's login exists, was signed in no earlier than its password's
 * last change, and its member has a role (a removed member's sign-in
 * token opens nothing). Read afresh; a failed read refuses (500).
 */
export async function requireStaffStanding(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) {
  try {
    const auth = (req as Partial<AuthenticatedMedusaRequest>).auth_context as Auth | undefined
    const issued = auth?.iat
    if (!auth?.actor_id || !auth.auth_identity_id || typeof issued !== "number") {
      refuse(req, res, "app_exchange_unreadable")
      return
    }
    const standing = await staffStanding(req.scope, {
      userId: auth.actor_id,
      identityId: auth.auth_identity_id,
      provedAt: issued,
    })
    if (standing !== "ok") {
      refuse(req, res, `app_exchange_${standing}`)
      return
    }
    next()
  } catch (error) {
    next(error)
  }
}

// As long as a sign-in token is exchangeable at all (`requireSignInToken`)
const EXCHANGE_MEMORY_MS = SIGN_IN_TOKEN_MAX_AGE_SECONDS * 1000

/** The key a sign-in token's exchange is remembered by: its SHA-256, never the token. */
export const exchangeKeyOf = (token: string): string =>
  `staff_app:exchange:${createHash("sha256").update(token).digest("hex")}`

/**
 * One sign-in token, one app session: the first exchange is remembered
 * (the shop's shared counters, Redis under its namespace, ten minutes) and
 * a second one is refused. Runs last, so a request refused before it does
 * not use the token up. A store that fails refuses (500), never lets a
 * second exchange through.
 */
export function exchangeOnce(store: () => RateLimitStore = sharedRateLimitStore) {
  return async (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
    try {
      const token = bearerTokenOf(req)
      if (!token) {
        refuse(req, res, "app_exchange_unreadable")
        return
      }
      const { count } = await store().hit(exchangeKeyOf(token), EXCHANGE_MEMORY_MS)
      if (count !== 1) {
        refuse(req, res, "app_exchange_repeated")
        return
      }
      next()
    } catch (error) {
      next(error)
    }
  }
}
