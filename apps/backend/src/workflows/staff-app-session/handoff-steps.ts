import type { MedusaContainer } from "@medusajs/framework/types"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { secondsAt, staffStanding } from "../../api/http/staff-app-standing"
import { AUDIT_LOG_MODULE } from "../../modules/audit-log"
import type AuditLogModuleService from "../../modules/audit-log/service"
import { STAFF_APP_SESSION_MODULE } from "../../modules/staff-app-session"
import type StaffAppSessionModuleService from "../../modules/staff-app-session/service"
import type { HandoffChallenge } from "../../modules/staff-app-session/service"
import type { RequestFacts } from "./steps"

/**
 * The one-step sign-in's handoff steps (adr/0094 Ek 2026-12-11b). No step
 * sees a handoff, a password or an address: the route hands over the
 * handoff's keyed hash. Each is recorded in the shop's audit log as a
 * `system` entry naming the member and the handoff's row.
 */

export const APP_HANDOFF_RESOURCE = "staff_app_handoff"

type Container = Pick<MedusaContainer, "resolve">

const handoffs = (container: Container) =>
  container.resolve<StaffAppSessionModuleService>(STAFF_APP_SESSION_MODULE)

async function record(
  container: Container,
  entry: { action: string; user_id: string; handoff_id: string; facts: RequestFacts | null }
): Promise<void> {
  await container.resolve<AuditLogModuleService>(AUDIT_LOG_MODULE).record({
    kind: "system",
    action: entry.action,
    actor_type: "user",
    actor_id: entry.user_id,
    resource_type: APP_HANDOFF_RESOURCE,
    resource_id: entry.handoff_id,
    outcome: 200,
    changes: {},
    ...(entry.facts ?? {}),
  })
}

export interface IssueHandoffInput {
  id: string
  handoff_hash: string
  user_id: string
  auth_identity_id: string
  mfa_challenge: HandoffChallenge | null
  /** When it can no longer be redeemed (ISO). */
  expires_at: string
}

/** The handoff's row; undone, it goes. */
export const issueAppHandoffStep = createStep(
  "staff-app-handoff-issue",
  async (input: IssueHandoffInput, { container }) => {
    const id = await handoffs(container).issueHandoff({
      ...input,
      expires_at: new Date(input.expires_at),
      now: new Date(),
    })
    return new StepResponse(id, id)
  },
  async (id: string | undefined, { container }) => {
    if (id) {
      await handoffs(container).deleteStaffAppHandoffs(id)
    }
  }
)

/** The issue in the audit log: the last step, so nothing after it asks it back. */
export const recordAppHandoffIssuedStep = createStep(
  "staff-app-handoff-record-issue",
  async (input: { handoff: IssueHandoffInput; facts: RequestFacts | null }, { container }) => {
    await record(container, {
      action: "staff_app.handoff_issued",
      user_id: input.handoff.user_id,
      handoff_id: input.handoff.id,
      facts: input.facts,
    })
    return new StepResponse(undefined)
  }
)

/** A redeemed handoff, as the route reads it (no dates: a workflow result may be serialized). */
export interface RedeemedHandoff {
  user_id: string
  auth_identity_id: string
  mfa_challenge: HandoffChallenge | null
}

/**
 * One redemption: the module's conditional take (once, unexpired), then
 * the member's standing as at the handoff's making (its login still there,
 * no password change since, still on the team). Null for any miss; the
 * handoff is used up either way.
 */
export async function redeemHandoff(
  container: Container,
  input: { hash: string; facts: RequestFacts | null },
  now: Date = new Date()
): Promise<RedeemedHandoff | null> {
  const taken = await handoffs(container).takeHandoff({ hash: input.hash, now })
  if (!taken) {
    return null
  }
  const standing = await staffStanding(container, {
    userId: taken.user_id,
    identityId: taken.auth_identity_id,
    provedAt: secondsAt(taken.created_at),
  })
  if (standing !== "ok") {
    return null
  }
  await record(container, {
    action: "staff_app.handoff_redeemed",
    user_id: taken.user_id,
    handoff_id: taken.id,
    facts: input.facts,
  })
  return {
    user_id: taken.user_id,
    auth_identity_id: taken.auth_identity_id,
    mfa_challenge: taken.mfa_challenge,
  }
}

/** `redeemHandoff` as a step. Not undone: a used handoff stays used. */
export const redeemAppHandoffStep = createStep(
  "staff-app-handoff-redeem",
  async (input: { hash: string; facts: RequestFacts | null }, { container }) =>
    new StepResponse(await redeemHandoff(container, input))
)
