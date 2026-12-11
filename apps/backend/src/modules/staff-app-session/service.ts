import type { EntityManager } from "@medusajs/framework/mikro-orm/knex"
import type { Context } from "@medusajs/framework/types"
import {
  InjectManager,
  InjectTransactionManager,
  MedusaContext,
  MedusaService,
} from "@medusajs/framework/utils"
import { purgeHandoffRows, takeHandoffRow } from "./handoff-statements"
import type { HandoffChallenge, TakenHandoff } from "./handoff-statements"
import { StaffAppHandoff } from "./models/staff-app-handoff"
import { APP_SESSION_END_REASONS, StaffAppSession } from "./models/staff-app-session"

export type { HandoffChallenge, TakenHandoff } from "./handoff-statements"

/** A handoff expired this long ago goes when the next one is made. */
const HANDOFF_KEEP_MS = 24 * 60 * 60 * 1000

export type AppSessionEndReason = (typeof APP_SESSION_END_REASONS)[number]

/** What an access token copies from its session. */
export interface AppSessionFacts {
  id: string
  user_id: string
  auth_identity_id: string
  mfa_enabled: boolean
  mfa_completed_at: Date | null
  /** When its credentials were last proved (the sign-in, or a password change from it). */
  opened_at: Date
}

export type RotateOutcome =
  | { outcome: "rotated"; session: AppSessionFacts }
  | { outcome: "reused"; user_id: string }
  | { outcome: "invalid" }

interface SessionRow {
  id: string
  user_id: string
  auth_identity_id: string
  mfa_enabled: boolean
  mfa_completed_at: Date | string | null
  opened_at: Date | string
}

const RETURNING =
  "RETURNING id, user_id, auth_identity_id, mfa_enabled, mfa_completed_at, opened_at"

const factsOf = (row: SessionRow): AppSessionFacts => ({
  id: row.id,
  user_id: row.user_id,
  auth_identity_id: row.auth_identity_id,
  mfa_enabled: row.mfa_enabled,
  mfa_completed_at: row.mfa_completed_at === null ? null : new Date(row.mfa_completed_at),
  opened_at: new Date(row.opened_at),
})

function managerOf(sharedContext: Context): EntityManager {
  const manager = (sharedContext.transactionManager ?? sharedContext.manager) as
    EntityManager | undefined
  if (!manager) {
    throw new Error("staff_app_session: no manager")
  }
  return manager
}

/**
 * The staff app's sessions (adr/0094 Ek 2026-12-11 §2). Each change that
 * must not race is one conditional statement: of two refreshes with the
 * same token only one rotates, and a revoked or expired session never does.
 */
class StaffAppSessionModuleService extends MedusaService({ StaffAppSession, StaffAppHandoff }) {
  /**
   * A one-step sign-in's handoff (adr/0094 Ek 2026-12-11b): its row, by
   * the handoff's keyed hash; handoffs expired over a day ago go with it.
   */
  @InjectTransactionManager()
  async issueHandoff(
    input: {
      id: string
      handoff_hash: string
      user_id: string
      auth_identity_id: string
      mfa_challenge: HandoffChallenge | null
      expires_at: Date
      now: Date
    },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<string> {
    await purgeHandoffRows(
      managerOf(sharedContext),
      new Date(input.now.getTime() - HANDOFF_KEEP_MS)
    )
    await this.createStaffAppHandoffs(
      {
        id: input.id,
        handoff_hash: input.handoff_hash,
        user_id: input.user_id,
        auth_identity_id: input.auth_identity_id,
        mfa_challenge: input.mfa_challenge as unknown as Record<string, unknown> | null,
        expires_at: input.expires_at,
        used_at: null,
      },
      sharedContext
    )
    return input.id
  }

  /** Redeems a handoff once: its row, or null when unknown, used or expired. */
  @InjectTransactionManager()
  async takeHandoff(
    input: { hash: string; now: Date },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<TakenHandoff | null> {
    return takeHandoffRow(managerOf(sharedContext), input)
  }

  /** Deletes handoffs that expired before `before` (the retention job). Returns how many. */
  @InjectTransactionManager()
  async purgeHandoffs(before: Date, @MedusaContext() sharedContext: Context = {}): Promise<number> {
    return purgeHandoffRows(managerOf(sharedContext), before)
  }

  /**
   * Rotates the session's refresh token: `presented` must be the current
   * hash. The previous hash presented again is a reuse: the session ends
   * on the spot (`reuse`). Anything else is only invalid, so knowing a
   * session id without its secret ends nobody's session.
   */
  @InjectTransactionManager()
  async rotate(
    input: { id: string; presented: string; next: string; now: Date; lifetimeMs: number },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<RotateOutcome> {
    const manager = managerOf(sharedContext)
    const expires = new Date(input.now.getTime() + input.lifetimeMs)
    const rotated: SessionRow[] = await manager.execute(
      `UPDATE staff_app_session
       SET previous_hash = refresh_hash, refresh_hash = ?, last_used_at = ?, expires_at = ?, updated_at = ?
       WHERE id = ? AND refresh_hash = ? AND revoked_at IS NULL AND expires_at > ? AND deleted_at IS NULL
       ${RETURNING}`,
      [input.next, input.now, expires, input.now, input.id, input.presented, input.now]
    )
    const [row] = rotated
    if (row) {
      return { outcome: "rotated", session: factsOf(row) }
    }
    const reused: { user_id: string }[] = await manager.execute(
      `UPDATE staff_app_session
       SET revoked_at = ?, revoked_reason = 'reuse', updated_at = ?
       WHERE id = ? AND previous_hash = ? AND revoked_at IS NULL AND deleted_at IS NULL
       RETURNING user_id`,
      [input.now, input.now, input.id, input.presented]
    )
    const [family] = reused
    return family ? { outcome: "reused", user_id: family.user_id } : { outcome: "invalid" }
  }

  /**
   * Ends the member's open sessions, all or one (`only`), or all but one
   * (`except`). Returns the ids it ended.
   */
  @InjectTransactionManager()
  async endSessions(
    input: {
      user_id: string
      reason: AppSessionEndReason
      only?: string | null
      except?: string | null
      now?: Date
    },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<string[]> {
    const manager = managerOf(sharedContext)
    const now = input.now ?? new Date()
    const params: unknown[] = [now, input.reason, now, input.user_id]
    let narrow = ""
    if (input.only) {
      narrow += " AND id = ?"
      params.push(input.only)
    }
    if (input.except) {
      narrow += " AND id <> ?"
      params.push(input.except)
    }
    const ended: { id: string }[] = await manager.execute(
      `UPDATE staff_app_session
       SET revoked_at = ?, revoked_reason = ?, updated_at = ?
       WHERE user_id = ? AND revoked_at IS NULL AND deleted_at IS NULL${narrow}
       RETURNING id`,
      params
    )
    return ended.map((row) => row.id)
  }

  /**
   * The member's own session proved their credentials again (their
   * password changed from it): its `opened_at` moves to `at`, so the
   * password-change check keeps it. True when an open session of theirs moved.
   */
  @InjectTransactionManager()
  async reopen(
    input: { id: string; user_id: string; at: Date },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<boolean> {
    const moved: { id: string }[] = await managerOf(sharedContext).execute(
      `UPDATE staff_app_session
       SET opened_at = ?, updated_at = ?
       WHERE id = ? AND user_id = ? AND revoked_at IS NULL AND expires_at > ? AND deleted_at IS NULL
       RETURNING id`,
      [input.at, input.at, input.id, input.user_id, input.at]
    )
    return moved.length > 0
  }

  /** The session while it is open (not ended, not expired), else null. */
  @InjectManager()
  async openSession(
    id: string,
    now: Date = new Date(),
    @MedusaContext() sharedContext: Context = {}
  ): Promise<AppSessionFacts | null> {
    const [row] = await this.listStaffAppSessions(
      { id },
      {
        take: 1,
        select: [
          "id",
          "user_id",
          "auth_identity_id",
          "mfa_enabled",
          "mfa_completed_at",
          "opened_at",
          "expires_at",
          "revoked_at",
        ],
      },
      sharedContext
    )
    if (row?.revoked_at !== null || new Date(row.expires_at).getTime() <= now.getTime()) {
      return null
    }
    return factsOf(row)
  }

  /** How many sessions the member has open. */
  @InjectManager()
  async openCount(
    userId: string,
    now: Date = new Date(),
    @MedusaContext() sharedContext: Context = {}
  ): Promise<number> {
    const rows: { count: string | number }[] = await managerOf(sharedContext).execute(
      `SELECT count(*) AS count FROM staff_app_session
       WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ? AND deleted_at IS NULL`,
      [userId, now]
    )
    return Number(rows[0]?.count ?? 0)
  }

  /**
   * Deletes sessions ended (revoked or expired) before `before`
   * (docs/kvkk-envanter.md §4: 30 days after their end). Returns how many.
   */
  @InjectTransactionManager()
  async purgeEnded(before: Date, @MedusaContext() sharedContext: Context = {}): Promise<number> {
    const gone: unknown[] = await managerOf(sharedContext).execute(
      `DELETE FROM staff_app_session
       WHERE (revoked_at IS NOT NULL AND revoked_at < ?) OR expires_at < ?
       RETURNING id`,
      [before, before]
    )
    return gone.length
  }
}

export default StaffAppSessionModuleService
