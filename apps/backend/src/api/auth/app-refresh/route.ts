import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { appTokens } from "../../../lib/staff/app-session/issue"
import {
  SESSION_LIFETIME_MS,
  newRefreshToken,
  refreshHash,
  sessionOfRefreshToken,
} from "../../../lib/staff/app-session/tokens"
import { refreshStaffAppSessionWorkflow } from "../../../workflows/staff-app-session"
import { requestFactsOf } from "../../http/staff-app-session"
import { rejectRequest } from "../../http/reject"
import type { AuthPostAppRefreshType } from "../app-session/validators"

/**
 * POST /auth/app-refresh (adr/0094 Ek 2026-12-11 §2): a refresh token for
 * a new pair. The session slides 30 days from now; the old token becomes
 * the previous one, and presenting it again ends the whole session
 * (reuse). One and the same 401 for a token that is malformed, unknown,
 * expired, ended or reused: the answer says nothing about the session.
 */
export async function POST(
  req: MedusaRequest<AuthPostAppRefreshType>,
  res: MedusaResponse
): Promise<void> {
  res.setHeader("Cache-Control", "no-store")
  const presented = req.validatedBody.refresh_token
  const sessionId = sessionOfRefreshToken(presented)
  if (sessionId) {
    const next = newRefreshToken(sessionId)
    const { result } = await refreshStaffAppSessionWorkflow(req.scope).run({
      input: {
        id: sessionId,
        presented_hash: refreshHash(presented),
        next_hash: refreshHash(next),
        lifetime_ms: SESSION_LIFETIME_MS,
        facts: requestFactsOf(req),
      },
    })
    if (result.outcome === "rotated") {
      const { session } = result
      res.json(
        appTokens(
          req.scope,
          {
            userId: session.user_id,
            authIdentityId: session.auth_identity_id,
            sessionId: session.id,
            mfaEnabled: session.mfa_enabled,
            // A workflow result may come back serialized: the time as text
            mfaCompletedAt: session.mfa_completed_at ? new Date(session.mfa_completed_at) : null,
          },
          next
        )
      )
      return
    }
  }
  rejectRequest(
    req,
    res,
    401,
    { type: "unauthorized", message: "staff_app.refresh_invalid" },
    "app_refresh_invalid"
  )
}
