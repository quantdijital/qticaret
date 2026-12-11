import type { MedusaContainer } from "@medusajs/framework/types"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules, generateEntityId } from "@medusajs/framework/utils"
import { STAFF_APP_HANDOFF_TTL_MS } from "@qticaret/types/control-plane"
import type { AppSignInShopAnswer } from "@qticaret/types/control-plane"
import { handoffHash, newHandoff } from "../../../../lib/staff/app-session/handoff"
import type { HandoffChallenge } from "../../../../modules/staff-app-session/service"
import { issueStaffAppHandoffWorkflow } from "../../../../workflows/staff-app-session"
import { rejectRequest } from "../../../http/reject"
import { staffStanding } from "../../../http/staff-app-standing"
import { requestFactsOf } from "../../../http/staff-app-session"
import { mfaAvailable } from "../../../http/staff-guard"

/**
 * POST /internal/control-plane/app-sign-in (adr/0094 Ek 2026-12-11b): the
 * control plane, signed (`requireControlPlaneRequest`), asks whether this
 * address and password are a team member's here. The password is checked
 * as `POST /auth/user/emailpass` checks it, behind the same lockout
 * (`guardStaffSignIn` counts every answer that is not 2xx). A match makes
 * a one-time handoff the app redeems at `POST /auth/app-handoff` within a
 * minute; only its keyed hash is stored. Every miss answers one and the
 * same 401. The password and the address are never logged nor kept.
 */

interface Body {
  email: string
  password: string
}

interface Proved {
  identityId: string
  userId: string
  challenge: HandoffChallenge | null
}

const userIdOf = (metadata: Record<string, unknown> | null | undefined): string | null => {
  const id = metadata?.["user_id"]
  return typeof id === "string" && id !== "" ? id : null
}

/**
 * The login the password opens and its member, or why not (a reason for
 * the log, never the address). With 2FA the right password is answered
 * with the shop's own challenge instead of the identity.
 */
async function proveLogin(
  container: Pick<MedusaContainer, "resolve">,
  body: Body
): Promise<Proved | string> {
  const auth = container.resolve(Modules.AUTH)
  const result = await auth.authenticate("emailpass", {
    body: { email: body.email, password: body.password },
  })
  // With 2FA on, Medusa answers the right password with `success`, the identity
  // and a challenge together (`applyMfaRequirement_`): a challenge always wins; one
  // beside a failure is never taken for a right password
  const challenge = result.success ? result.mfaChallenge : undefined
  let identityId: string | undefined
  let userId: string | null = null
  if (result.success && result.authIdentity) {
    identityId = result.authIdentity.id
    userId = userIdOf(result.authIdentity.app_metadata)
  } else if (challenge?.auth_identity_id) {
    identityId = challenge.auth_identity_id
    const [identity] = await auth.listAuthIdentities(
      { id: [identityId] },
      { select: ["id", "app_metadata"], take: 1 }
    )
    userId = userIdOf(identity?.app_metadata)
  }
  if (!identityId) {
    return "app_sign_in_wrong_password"
  }
  if (!userId) {
    return "app_sign_in_no_user"
  }
  const standing = await staffStanding(container, {
    userId,
    identityId,
    provedAt: Math.floor(Date.now() / 1000),
  })
  if (standing !== "ok") {
    return `app_sign_in_${standing}`
  }
  return {
    identityId,
    userId,
    challenge: challenge
      ? {
          id: challenge.id,
          methods: (challenge.methods as unknown[]).filter(
            (method): method is string => typeof method === "string"
          ),
        }
      : null,
  }
}

export async function POST(req: MedusaRequest<Body>, res: MedusaResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store")
  const proved = await proveLogin(req.scope, req.validatedBody)
  if (typeof proved === "string") {
    rejectRequest(
      req,
      res,
      401,
      { type: "unauthorized", message: "staff_app.sign_in_failed" },
      proved
    )
    return
  }
  const handoff = newHandoff()
  await issueStaffAppHandoffWorkflow(req.scope).run({
    input: {
      handoff: {
        id: generateEntityId(undefined, "apphof"),
        handoff_hash: handoffHash(handoff),
        user_id: proved.userId,
        auth_identity_id: proved.identityId,
        // Kept even where 2FA is off on a developer's machine: the redemption then
        // answers as `skipMfaChallengeWhenOff` makes Medusa's own sign-in answer
        mfa_challenge: proved.challenge,
        expires_at: new Date(Date.now() + STAFF_APP_HANDOFF_TTL_MS).toISOString(),
      },
      facts: requestFactsOf(req),
    },
  })
  const answer: AppSignInShopAnswer = {
    handoff,
    mfa_required: proved.challenge !== null && mfaAvailable(),
  }
  res.status(200).json(answer)
}
