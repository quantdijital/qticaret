import type { MedusaContainer } from "@medusajs/framework/types"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { AUDIT_LOG_MODULE } from "../../modules/audit-log"
import type AuditLogModuleService from "../../modules/audit-log/service"
import { STAFF_APP_SESSION_MODULE } from "../../modules/staff-app-session"
import type StaffAppSessionModuleService from "../../modules/staff-app-session/service"
import type { AppSessionEndReason, RotateOutcome } from "../../modules/staff-app-session/service"
import { secondsAt, staffStanding } from "../../api/http/staff-app-standing"
import type { Standing } from "../../api/http/staff-app-standing"

/**
 * The staff app's session steps (adr/0094 Ek 2026-12-11). No step ever
 * sees a refresh token: the route makes it and hands over its keyed hash.
 * Each change is recorded in the shop's audit log as a `system` entry,
 * the device label and the reason only.
 */

export const APP_SESSION_RESOURCE = "staff_app_session"

export interface RequestFacts {
  request_id: string | null
  ip: string | null
  user_agent: string | null
}

type Container = Pick<MedusaContainer, "resolve">

const sessions = (container: Container) =>
  container.resolve<StaffAppSessionModuleService>(STAFF_APP_SESSION_MODULE)

async function record(
  container: Container,
  entry: {
    action: string
    user_id: string
    session_id: string | null
    outcome: number
    changes: Record<string, unknown>
    facts: RequestFacts | null
  }
): Promise<void> {
  await container.resolve<AuditLogModuleService>(AUDIT_LOG_MODULE).record({
    kind: "system",
    action: entry.action,
    actor_type: "user",
    actor_id: entry.user_id,
    resource_type: APP_SESSION_RESOURCE,
    resource_id: entry.session_id,
    outcome: entry.outcome,
    changes: entry.changes,
    ...(entry.facts ?? {}),
  })
}

export interface OpenSessionInput {
  id: string
  user_id: string
  auth_identity_id: string
  refresh_hash: string
  device_label: string | null
  mfa_enabled: boolean
  mfa_completed_at: string | null
  /** When it ends unless refreshed (ISO). */
  expires_at: string
}

/** The session row; undone, it goes. */
export const openAppSessionStep = createStep(
  "staff-app-session-open",
  async (input: OpenSessionInput, { container }) => {
    const now = new Date()
    await sessions(container).createStaffAppSessions({
      id: input.id,
      user_id: input.user_id,
      auth_identity_id: input.auth_identity_id,
      refresh_hash: input.refresh_hash,
      previous_hash: null,
      device_label: input.device_label,
      mfa_enabled: input.mfa_enabled,
      mfa_completed_at: input.mfa_completed_at ? new Date(input.mfa_completed_at) : null,
      opened_at: now,
      last_used_at: now,
      expires_at: new Date(input.expires_at),
    })
    return new StepResponse(input.id, input.id)
  },
  async (id: string | undefined, { container }) => {
    if (id) {
      await sessions(container).deleteStaffAppSessions(id)
    }
  }
)

/** The opening in the audit log: the last step, so nothing after it asks it back. */
export const recordAppSessionOpenedStep = createStep(
  "staff-app-session-record-open",
  async (input: { session: OpenSessionInput; facts: RequestFacts | null }, { container }) => {
    await record(container, {
      action: "staff_app.session_opened",
      user_id: input.session.user_id,
      session_id: input.session.id,
      outcome: 200,
      changes: { device_label: input.session.device_label },
      facts: input.facts,
    })
    return new StepResponse(undefined)
  }
)

export interface RotateInput {
  id: string
  presented_hash: string
  next_hash: string
  lifetime_ms: number
  facts: RequestFacts | null
}

const END_FOR: Record<Exclude<Standing, "ok">, AppSessionEndReason> = {
  password_changed: "password_change",
  identity_missing: "staff_removed",
  not_staff: "staff_removed",
}

/**
 * An open session whose login is gone, whose password changed after it
 * opened, or whose member has no role any more (security review of PR
 * #735, O2 and D2) ends here, before any rotation: it mints nothing. True
 * when it ended. Read before rotating, so a failing read leaves the
 * presented token current (a retry is not taken for a reuse).
 */
async function endOutlived(container: Container, input: RotateInput): Promise<boolean> {
  const open = await sessions(container).openSession(input.id)
  if (!open) {
    return false
  }
  const standing = await staffStanding(container, {
    userId: open.user_id,
    identityId: open.auth_identity_id,
    provedAt: secondsAt(open.opened_at),
  })
  if (standing === "ok") {
    return false
  }
  const reason = END_FOR[standing]
  const ended = await sessions(container).endSessions({
    user_id: open.user_id,
    reason,
    only: input.id,
  })
  if (ended.length > 0) {
    await record(container, {
      action: "staff_app.session_ended",
      user_id: open.user_id,
      session_id: input.id,
      outcome: 401,
      changes: { reason, standing },
      facts: input.facts,
    })
  }
  return true
}

/**
 * One rotation (the module's conditional update), after the session's
 * standing (`endOutlived`). A reuse ends the session in the same
 * statement and is recorded here. Not undone: a rotated hash cannot be
 * put back without the old one, and nothing follows it.
 */
export const rotateAppSessionStep = createStep(
  "staff-app-session-rotate",
  async (input: RotateInput, { container }) => {
    if (await endOutlived(container, input)) {
      return new StepResponse<RotateOutcome>({ outcome: "invalid" })
    }
    const outcome: RotateOutcome = await sessions(container).rotate({
      id: input.id,
      presented: input.presented_hash,
      next: input.next_hash,
      now: new Date(),
      lifetimeMs: input.lifetime_ms,
    })
    if (outcome.outcome === "reused") {
      await record(container, {
        action: "staff_app.refresh_reused",
        user_id: outcome.user_id,
        session_id: input.id,
        outcome: 401,
        changes: { reason: "reuse" },
        facts: input.facts,
      })
    }
    return new StepResponse(outcome)
  }
)

export interface EndSessionsInput {
  user_id: string
  reason: AppSessionEndReason
  only?: string | null
  except?: string | null
  facts: RequestFacts | null
}

/** Ends the member's sessions (all, one, or all but one); recorded when any ended. */
export const endAppSessionsStep = createStep(
  "staff-app-session-end",
  async (input: EndSessionsInput, { container }) => {
    const ended = await sessions(container).endSessions({
      user_id: input.user_id,
      reason: input.reason,
      only: input.only ?? null,
      except: input.except ?? null,
    })
    if (ended.length > 0) {
      await record(container, {
        action: "staff_app.session_ended",
        user_id: input.user_id,
        session_id: ended.length === 1 ? (ended[0] ?? null) : null,
        outcome: 200,
        changes: { reason: input.reason, count: ended.length },
        facts: input.facts,
      })
    }
    return new StepResponse(ended)
  }
)

/**
 * The member changed their password from this app session: it proved the
 * new one, so its `opened_at` moves to now and the password-change check
 * keeps it. Nothing follows it in its workflow: not undone.
 */
export const reopenAppSessionStep = createStep(
  "staff-app-session-reopen",
  async (input: { id: string; user_id: string }, { container }) => {
    const moved = await sessions(container).reopen({ ...input, at: new Date() })
    return new StepResponse(moved)
  }
)
