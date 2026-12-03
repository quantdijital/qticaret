import type { Context } from "@medusajs/framework/types"
import { InjectManager, InjectTransactionManager, MedusaContext } from "@medusajs/framework/utils"
import type { ActionRow } from "../../lib/ai/chat/actions/block"
import { UNDO_TTL_MS } from "../../lib/ai/chat/actions/types"
import type { ActionStatus } from "../../lib/ai/chat/actions/types"
import { ACTION_COLUMNS, AiChatActionStore, managerOf } from "./actions-store"

/** A planned action as the "Planlananlar" list shows it: no table, no undo data. */
export interface ScheduledRow {
  id: string
  user_id: string
  conversation_id: string
  kind: ActionRow["kind"]
  locale: ActionRow["locale"]
  status: ActionStatus
  summary: string
  zone: string | null
  error_code: string | null
  run_at: Date | string | null
  revert_at: Date | string | null
  ran_at: Date | string | null
  /** Whether its undo is kept: a planned return can run only with it. */
  has_undo: boolean
  updated_at: Date | string
}

/**
 * A plan still ahead, as SQL: to run, or a return to make (done, or a run
 * failed mid-way that kept what it wrote). Such a row is never deleted
 * with its conversation or its person (PR #697 review C1).
 */
export const PENDING_PLAN = `(status = 'scheduled' OR (status IN ('done', 'failed')
  AND revert_at IS NOT NULL AND jsonb_typeof(result->'undo') = 'object'))`

/**
 * A run or a return in flight, as SQL: its row takes what it writes (its
 * undo, its planned return), so nothing deletes it under the write (PR
 * #697 review Y1). One with a planned time is closed by the job when cut
 * short; one without is kept an hour, then is an old row like any other.
 */
export const IN_FLIGHT = `(status IN ('confirmed', 'undoing') AND (run_at IS NOT NULL
  OR revert_at IS NOT NULL OR updated_at > now() - interval '1 hour'))`

/** Rows no delete takes: a plan still ahead, or a write in flight. */
export const KEPT_ACTION = `(${PENDING_PLAN} OR ${IN_FLIGHT})`

/** How long a planned action that ran, failed or was cancelled stays on the list. */
export const SCHEDULED_RECENT_MS = 7 * 24 * 60 * 60_000

const SCHEDULED_COLUMNS = `id, user_id, conversation_id, kind, locale, status,
  preview->>'summary' AS summary, preview->>'zone' AS zone, error_code,
  run_at, revert_at, ran_at,
  (jsonb_typeof(result->'undo') = 'object') AS has_undo, updated_at`

/**
 * Planned actions (adr/0093 Ek "Planlı eylemler"): what the minute job
 * finds due and takes, one statement each so two runs never take the same
 * one, and the list of what is planned. The job alone reaches an action
 * without its person (it runs what that person approved); a cancel from
 * the list reaches another's only for a manager, decided by the route.
 */
export class AiChatScheduleStore extends AiChatActionStore {
  /** An action by its id alone: the job's, and a manager's cancel from the list. */
  @InjectManager()
  async actionById(id: string, @MedusaContext() sharedContext: Context = {}) {
    const [row] = await managerOf(sharedContext).execute<ActionRow[]>(
      `SELECT ${ACTION_COLUMNS} FROM ai_chat_action WHERE id = ? AND deleted_at IS NULL`,
      [id]
    )
    return row ?? null
  }

  /** The ids due now: planned runs (`run`) or planned returns (`revert`), the oldest first. */
  @InjectManager()
  async dueActions(
    due: "run" | "revert",
    now: Date,
    limit: number,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<{ id: string; user_id: string }[]> {
    return await managerOf(sharedContext).execute<{ id: string; user_id: string }[]>(
      due === "run"
        ? `SELECT id, user_id FROM ai_chat_action
            WHERE status = 'scheduled' AND run_at <= ? AND deleted_at IS NULL
            ORDER BY run_at LIMIT ?`
        : `SELECT id, user_id FROM ai_chat_action
            WHERE status IN ('done', 'failed') AND revert_at <= ? AND jsonb_typeof(result->'undo') = 'object' AND deleted_at IS NULL
            ORDER BY revert_at LIMIT ?`,
      [now, limit]
    )
  }

  /**
   * Planned runs and returns cut short (no sign of life since `cutoff`):
   * the job closes them as a click would (PR #697 review O3).
   */
  @InjectManager()
  async stuckPlans(
    cutoff: Date,
    limit: number,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<ActionRow[]> {
    return await managerOf(sharedContext).execute<ActionRow[]>(
      `SELECT ${ACTION_COLUMNS} FROM ai_chat_action
        WHERE status IN ('confirmed', 'undoing') AND updated_at <= ?
          AND (run_at IS NOT NULL OR revert_at IS NOT NULL) AND deleted_at IS NULL
        ORDER BY updated_at LIMIT ?`,
      [cutoff, limit]
    )
  }

  /**
   * Takes a due action for the job in one statement: a planned run
   * scheduled → confirmed, a planned return done → undoing, only while its
   * time has come; null when another run (or a click) took it first.
   */
  @InjectTransactionManager()
  async claimDue(
    id: string,
    due: "run" | "revert",
    now: Date,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<ActionRow | null> {
    const [row] = await managerOf(sharedContext).execute<ActionRow[]>(
      due === "run"
        ? `UPDATE ai_chat_action SET status = 'confirmed', updated_at = ?
            WHERE id = ? AND status = 'scheduled' AND run_at <= ? AND deleted_at IS NULL
            RETURNING ${ACTION_COLUMNS}`
        : `UPDATE ai_chat_action SET status = 'undoing', updated_at = ?
            WHERE id = ? AND status IN ('done', 'failed') AND revert_at <= ? AND deleted_at IS NULL
            RETURNING ${ACTION_COLUMNS}`,
      [now, id, now]
    )
    return row ?? null
  }

  /** Planned runs within `before` whose person was not yet reminded. */
  @InjectManager()
  async dueReminders(
    now: Date,
    before: number,
    limit: number,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<ActionRow[]> {
    return await managerOf(sharedContext).execute<ActionRow[]>(
      `SELECT ${ACTION_COLUMNS} FROM ai_chat_action
        WHERE status = 'scheduled' AND reminded_at IS NULL AND run_at <= ? AND run_at > ?
          AND deleted_at IS NULL
        ORDER BY run_at LIMIT ?`,
      [new Date(now.getTime() + before), now, limit]
    )
  }

  /** Marks the reminder sent, once: false when another run marked it first. */
  @InjectTransactionManager()
  async markReminded(
    id: string,
    now: Date,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<boolean> {
    const rows = await managerOf(sharedContext).execute<{ id: string }[]>(
      `UPDATE ai_chat_action SET reminded_at = ?
        WHERE id = ? AND status = 'scheduled' AND reminded_at IS NULL RETURNING id`,
      [now, id]
    )
    return rows.length > 0
  }

  /**
   * The planned return taken off (it stays done): "Geri al" comes back
   * for what is left of its 15 minutes from the run. Null when there was
   * none to take off. `userId` null: a manager's, whoever's it is.
   */
  @InjectTransactionManager()
  async dropRevert(
    id: string,
    userId: string | null,
    now: Date,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<ActionRow | null> {
    const [row] = await managerOf(sharedContext).execute<ActionRow[]>(
      `UPDATE ai_chat_action
          SET revert_at = NULL, updated_at = ?,
              undo_until = CASE WHEN ran_at + (? * interval '1 millisecond') > ?
                                THEN ran_at + (? * interval '1 millisecond') ELSE NULL END
        WHERE id = ? AND status IN ('done', 'failed') AND revert_at IS NOT NULL AND deleted_at IS NULL
          ${userId === null ? "" : "AND user_id = ?"}
        RETURNING ${ACTION_COLUMNS}`,
      [now, UNDO_TTL_MS, now, UNDO_TTL_MS, id, ...(userId === null ? [] : [userId])]
    )
    return row ?? null
  }

  /**
   * The planned actions of the shop (`userId` null) or of one person:
   * every one still ahead (to run, or to be put back), and those settled
   * in the last week. The upcoming first, by their next time.
   */
  @InjectManager()
  async scheduledActions(
    userId: string | null,
    now: Date,
    limit: number,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<ScheduledRow[]> {
    return await managerOf(sharedContext).execute<ScheduledRow[]>(
      `SELECT ${SCHEDULED_COLUMNS} FROM ai_chat_action
        WHERE deleted_at IS NULL AND (run_at IS NOT NULL OR revert_at IS NOT NULL)
          ${userId === null ? "" : "AND user_id = ?"}
          AND approved_at IS NOT NULL
          AND (${PENDING_PLAN}
               OR updated_at >= ?)
        ORDER BY CASE WHEN ${PENDING_PLAN}
                      THEN 0 ELSE 1 END,
                 CASE WHEN status = 'scheduled' THEN run_at ELSE revert_at END ASC NULLS LAST,
                 updated_at DESC
        LIMIT ?`,
      [...(userId === null ? [] : [userId]), new Date(now.getTime() - SCHEDULED_RECENT_MS), limit]
    )
  }
}
