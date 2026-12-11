import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { generateEntityId } from "@medusajs/framework/utils"
import { appTokens } from "../../../lib/staff/app-session/issue"
import {
  SESSION_LIFETIME_MS,
  deviceLabelOf,
  newRefreshToken,
  refreshHash,
} from "../../../lib/staff/app-session/tokens"
import { openStaffAppSessionWorkflow } from "../../../workflows/staff-app-session"
import { endAppSessions, requestFactsOf, verifiedAppSessionOf } from "../../http/staff-app-session"
import type { AuthPostAppSessionType } from "./validators"

/**
 * POST /auth/app-session (adr/0094 Ek 2026-12-11 §3): the staff app trades
 * Medusa's sign-in token (password, then the 2FA code when the member uses
 * one; fresh, checked before) for an app session: a quarter-hour access
 * token and a refresh token. The refresh token is made here and only its
 * keyed hash goes to the workflow; the answer is never cached.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AuthPostAppSessionType>,
  res: MedusaResponse
): Promise<void> {
  const auth = req.auth_context as AuthenticatedMedusaRequest["auth_context"] & {
    mfa_enabled?: unknown
    mfa_challenge_completed_at?: unknown
  }
  const id = generateEntityId(undefined, "appses")
  const refreshToken = newRefreshToken(id)
  const mfaEnabled = auth.mfa_enabled === true
  const completed =
    typeof auth.mfa_challenge_completed_at === "string" ? auth.mfa_challenge_completed_at : null
  await openStaffAppSessionWorkflow(req.scope).run({
    input: {
      session: {
        id,
        user_id: auth.actor_id,
        auth_identity_id: auth.auth_identity_id,
        refresh_hash: refreshHash(refreshToken),
        device_label: deviceLabelOf(req.validatedBody.device_label),
        mfa_enabled: mfaEnabled,
        mfa_completed_at: completed,
        expires_at: new Date(Date.now() + SESSION_LIFETIME_MS).toISOString(),
      },
      facts: requestFactsOf(req),
    },
  })
  res.setHeader("Cache-Control", "no-store")
  res.status(201).json(
    appTokens(
      req.scope,
      {
        userId: auth.actor_id,
        authIdentityId: auth.auth_identity_id,
        sessionId: id,
        mfaEnabled,
        mfaCompletedAt: completed ? new Date(completed) : null,
      },
      refreshToken
    )
  )
}

/** DELETE /auth/app-session: the app signs out; its session (and refresh chain) ends. */
export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const sessionId = verifiedAppSessionOf(req)
  if (sessionId) {
    await endAppSessions(req.scope, {
      userId: req.auth_context.actor_id,
      reason: "logout",
      only: sessionId,
      facts: requestFactsOf(req),
    })
  }
  res.setHeader("Cache-Control", "no-store")
  res.json({ success: true })
}
