import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { generateJwtTokenWithChecks } from "@medusajs/medusa/api/auth/utils/generate-jwt-token"
import { handoffHash } from "../../../lib/staff/app-session/handoff"
import { redeemStaffAppHandoffWorkflow } from "../../../workflows/staff-app-session"
import { rejectRequest } from "../../http/reject"
import { requestFactsOf } from "../../http/staff-app-session"

/**
 * POST /auth/app-handoff (adr/0094 Ek 2026-12-11b): the app redeems the
 * handoff the one-step sign-in made here, once, within a minute. The
 * answer is exactly Medusa's `POST /auth/user/emailpass` answer: the
 * sign-in token, or the 2FA challenge the password opened and its
 * actorless token. The app then goes on as after that sign-in (the 2FA
 * code, `POST /auth/app-session`). Unknown, used, expired, another
 * shop's, or a member no longer standing: one and the same 401.
 */

interface Body {
  handoff: string
}

type MfaChallenge = NonNullable<Parameters<typeof generateJwtTokenWithChecks>[1]["mfaChallenge"]>

export async function POST(req: MedusaRequest<Body>, res: MedusaResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store")
  const { result: redeemed } = await redeemStaffAppHandoffWorkflow(req.scope).run({
    input: { hash: handoffHash(req.validatedBody.handoff), facts: requestFactsOf(req) },
  })
  if (!redeemed) {
    rejectRequest(
      req,
      res,
      401,
      { type: "unauthorized", message: "staff_app.handoff_invalid" },
      "app_handoff_invalid"
    )
    return
  }
  const authIdentity = await req.scope
    .resolve(Modules.AUTH)
    .retrieveAuthIdentity(redeemed.auth_identity_id, { relations: ["provider_identities"] })
  // As Medusa's own sign-in route does before it makes the token (the audit names who)
  ;(req as MedusaRequest & { auth_context?: unknown }).auth_context = {
    actor_id: redeemed.user_id,
    actor_type: "user",
    auth_identity_id: authIdentity.id,
    app_metadata: {},
    user_metadata: {},
  }
  const answer = await generateJwtTokenWithChecks(req.scope, {
    authIdentity,
    ...(redeemed.mfa_challenge
      ? { mfaChallenge: redeemed.mfa_challenge as unknown as MfaChallenge }
      : {}),
    actorType: "user",
    authProvider: "emailpass",
  })
  res.status(200).json(answer)
}
