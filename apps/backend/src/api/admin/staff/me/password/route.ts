import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sealForRequest } from "../../../../../lib/staff/account"
import { forgetPushDevicesOnSecurityChange } from "../../../../../workflows/staff-push/retention"
import { changeStaffPasswordWorkflow } from "../../../../../workflows/staff/account"
import { newPasswordBinding } from "../../../../../workflows/staff/account-steps"
import { provedLoginOf } from "../../../../http/own-password"
import { endReauthWindows } from "../../../../http/reauth-window"
import { endOtherAppSessions, keepRequestingAppSession } from "../../../../http/staff-app-session"
import { endOtherSessions, renewSession } from "../../../../http/staff-sessions"
import type { AdminPostStaffPasswordType } from "../../validators"

/**
 * POST /admin/staff/me/password (the owner, 2026-11-06): the signed-in
 * member's own password. The current one was proved before this (and
 * their 2FA code, when they use it); the new one goes to the workflow
 * sealed for this request. Their other sessions end and this one gets a
 * new id; their staff app sessions end too, but the one asking (adr/0094
 * Ek 2026-12-11 §3), which is kept; their push devices are forgotten.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostStaffPasswordType>,
  res: MedusaResponse
): Promise<void> {
  const userId = req.auth_context.actor_id
  const login = provedLoginOf(req)
  await changeStaffPasswordWorkflow(req.scope).run({
    input: {
      user_id: userId,
      auth_identity_id: login.auth_identity_id,
      email: login.email,
      sealed_password: sealForRequest(req.validatedBody.new_password, newPasswordBinding(userId)),
    },
  })
  // The app session asking proved the new password: kept (its opened_at moves to now). Then
  // the others end, first of what follows (security review of PR #735, O2); one whose end
  // fails is refused anyway, as it opened before the change (`credentialsStanding`)
  await keepRequestingAppSession(req, userId)
  const appEnded = await endOtherAppSessions(req, userId, "password_change")
  // A step-up window opened before the change ends with it (adr/0040 Ek 2026-12-07)
  await endReauthWindows(userId)
  // And the push devices registered before it (security review B2, PR #731)
  await forgetPushDevicesOnSecurityChange(req.scope, userId)
  const ended = await endOtherSessions(req, userId)
  await renewSession(req, userId)
  res.json({ changed: true, sessions_ended: ended + appEnded })
}
