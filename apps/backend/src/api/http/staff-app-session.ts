import type {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import { errorSummary, logger } from "../../lib/logging"
import { SIGN_IN_TOKEN_MAX_AGE_SECONDS, appSessionOf } from "../../lib/staff/app-session/tokens"
import { STAFF_APP_SESSION_MODULE } from "../../modules/staff-app-session"
import type StaffAppSessionModuleService from "../../modules/staff-app-session/service"
import type { AppSessionEndReason } from "../../modules/staff-app-session/service"
import {
  endStaffAppSessionsWorkflow,
  reopenStaffAppSessionWorkflow,
} from "../../workflows/staff-app-session"
import type { RequestFacts } from "../../workflows/staff-app-session"
import { auditContext } from "./audit/context"
import { claimsOf } from "./bearer"
import { rejectRequest } from "./reject"
import { routePath } from "./request-path"
import { credentialsStanding, secondsAt } from "./staff-app-standing"

/**
 * The staff app's sessions as a request meets them (adr/0094 Ek
 * 2026-12-11 §2, §3). An app access token is good only while its session
 * is open: each request carrying one reads the session row (no cache, so
 * an ended session stops at the next request, not at the token's `exp`).
 * The bearer's claims are read unverified here, which can only refuse:
 * Medusa checks the signature before it lets anything through.
 */

type Container = Pick<MedusaContainer, "resolve">

const sessionsIn = (container: Container) =>
  container.resolve<StaffAppSessionModuleService>(STAFF_APP_SESSION_MODULE)

const authOf = (req: MedusaRequest) => (req as Partial<AuthenticatedMedusaRequest>).auth_context

/** The app session of the request's verified token (Medusa's auth context), or null. */
export function verifiedAppSessionOf(req: MedusaRequest): string | null {
  return appSessionOf(authOf(req) as Record<string, unknown> | undefined)
}

export function requestFactsOf(req: MedusaRequest): RequestFacts {
  const { request_id, ip, user_agent } = auditContext(req)
  return { request_id: request_id ?? null, ip: ip ?? null, user_agent: user_agent ?? null }
}

// Medusa's own routes that would turn an app token into a credential the
// session's end never reaches: a fresh one-day token, a cookie session
const CLOSED_TO_APP_TOKENS = new Set(["/auth/token/refresh", "/auth/session"])

const ended = (req: MedusaRequest, res: MedusaResponse, reason: string) => {
  rejectRequest(req, res, 401, { type: "unauthorized", message: "staff_app.session_ended" }, reason)
}

/**
 * `/admin/*` and `/auth/*`: a bearer naming an app session passes only
 * while that session is open and belongs to the token's member. On
 * Medusa's refresh and session routes an app token is refused outright.
 */
export async function guardAppSession(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) {
  try {
    const claims = claimsOf(req)
    const sessionId = appSessionOf(claims)
    if (!sessionId) {
      next()
      return
    }
    if (CLOSED_TO_APP_TOKENS.has(routePath(req))) {
      rejectRequest(
        req,
        res,
        401,
        { type: "unauthorized", message: "staff_app.route_closed" },
        "app_token_route_closed"
      )
      return
    }
    const session = await sessionsIn(req.scope).openSession(sessionId)
    if (!session || session.user_id !== claims?.["actor_id"]) {
      ended(req, res, "app_session_ended")
      return
    }
    // Opened before the password last changed, or its login gone: refused even when ending it
    // failed (security review of PR #735, O2)
    const standing = await credentialsStanding(req.scope, {
      identityId: session.auth_identity_id,
      provedAt: secondsAt(session.opened_at),
    })
    if (standing !== "ok") {
      ended(req, res, `app_session_${standing}`)
      return
    }
    next()
  } catch (error) {
    next(error)
  }
}

/**
 * `POST /auth/app-session`: only Medusa's own sign-in token, fresh (ten
 * minutes) and made for a user, opens an app session. An app access token
 * cannot open another. A plain Medusa token can (it is what a sign-in
 * gives); Medusa's own refresh no longer renews a staff token
 * (`staff-token-refresh.ts`, adr/0094 Ek §7.1).
 */
export function requireSignInToken(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) {
  const auth = authOf(req) as (Record<string, unknown> & { actor_type?: unknown }) | undefined
  const issued = auth?.["iat"]
  const fresh =
    typeof issued === "number" && issued >= Date.now() / 1000 - SIGN_IN_TOKEN_MAX_AGE_SECONDS
  if (auth?.actor_type !== "user" || appSessionOf(auth) !== null || !fresh) {
    rejectRequest(
      req,
      res,
      401,
      { type: "unauthorized", message: "staff_app.sign_in_required" },
      "app_exchange_refused"
    )
    return
  }
  next()
}

/** `DELETE /auth/app-session`: the token must be an app token (a sign-in token has no session). */
export function requireAppToken(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  if (verifiedAppSessionOf(req) === null) {
    ended(req, res, "app_token_required")
    return
  }
  next()
}

/**
 * Ends the member's app sessions; with `except`, all but that one (a
 * password change or "end others" from the app keeps the app signed in,
 * as the web keeps its own session). Returns how many ended. A failure is
 * logged and 0 returned, as the change itself has been made; with
 * `strict` it is thrown, for an end that runs before its change (a 2FA
 * reset, turning one's 2FA off), so the change waits for it. A password
 * change need not be strict: a session opened before it is refused anyway
 * (`credentialsStanding`).
 */
export async function endAppSessions(
  container: MedusaContainer,
  input: {
    userId: string
    reason: AppSessionEndReason
    except?: string | null
    only?: string | null
    facts?: RequestFacts | null
    strict?: boolean
  }
): Promise<number> {
  try {
    const { result } = await endStaffAppSessionsWorkflow(container).run({
      input: {
        user_id: input.userId,
        reason: input.reason,
        except: input.except ?? null,
        only: input.only ?? null,
        facts: input.facts ?? null,
      },
    })
    return result.length
  } catch (error) {
    logger.warn({ event: "staff_app.session_end_failed", err: errorSummary(error) })
    if (input.strict) {
      throw error
    }
    return 0
  }
}

/**
 * The request's own member: their other app sessions end (password
 * change, "end others", their 2FA turned off).
 */
export function endOtherAppSessions(
  req: MedusaRequest,
  userId: string,
  reason: Extract<AppSessionEndReason, "password_change" | "end_others" | "mfa_disabled">,
  options: { strict?: boolean } = {}
): Promise<number> {
  return endAppSessions(req.scope, {
    userId,
    reason,
    except: verifiedAppSessionOf(req),
    facts: requestFactsOf(req),
    ...(options.strict ? { strict: true } : {}),
  })
}

/**
 * `DELETE /auth/mfa/factors/:id` (one's own 2FA off): the member's other
 * app sessions end before the change, as their step-up windows do
 * (`endOwnWindows`), the asking one kept. Only when `when` holds (an
 * enabled factor; a setup left half-way ends nothing). A failure stops
 * the change (strict).
 */
export function endOtherAppSessionsBefore(
  reason: Extract<AppSessionEndReason, "mfa_disabled">,
  when: (req: MedusaRequest) => boolean | Promise<boolean>
) {
  return async (req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) => {
    try {
      const actor = authOf(req)
      if (actor?.actor_type === "user" && actor.actor_id && (await when(req))) {
        await endOtherAppSessions(req, actor.actor_id, reason, { strict: true })
      }
      next()
    } catch (error) {
      next(error)
    }
  }
}

/**
 * The member changed their password from this request: if it is an app
 * session of theirs, it proved the new password and is kept (its
 * `opened_at` moves to now). False when there is none or it did not move.
 */
export async function keepRequestingAppSession(
  req: MedusaRequest,
  userId: string
): Promise<boolean> {
  const id = verifiedAppSessionOf(req)
  if (!id) {
    return false
  }
  const { result } = await reopenStaffAppSessionWorkflow(req.scope).run({
    input: { id, user_id: userId },
  })
  return result
}

/** How many app sessions the member has open; null when it cannot be read. */
export async function openAppSessionCount(
  container: Container,
  userId: string
): Promise<number | null> {
  try {
    return await sessionsIn(container).openCount(userId)
  } catch (error) {
    logger.warn({ event: "staff_app.sessions_unreadable", err: errorSummary(error) })
    return null
  }
}
