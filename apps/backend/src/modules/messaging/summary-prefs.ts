import type { Context } from "@medusajs/framework/types"
import {
  InjectTransactionManager,
  MedusaContext,
  generateEntityId,
} from "@medusajs/framework/utils"
import { ConsentRecords } from "./consent-records"

interface Executor {
  execute: (sql: string, params: unknown[]) => Promise<unknown>
}

export type SummaryKind = "daily" | "weekly"

export interface SummaryPrefRow {
  user_id: string
  subscribed: boolean | null
  locale: string
  last_daily: string | null
  last_weekly: string | null
}

// The column a kind's last period is kept in; never from the caller's text
const COLUMN: Readonly<Record<SummaryKind, string>> = {
  daily: "last_daily",
  weekly: "last_weekly",
}

/**
 * The summary e-mail's rows (Özet e-postası): a member's own word on it
 * and the periods it last went for. A period is claimed before its send,
 * in one statement, so two runs never both send it; a send that fails
 * gives it back for the next run.
 */
export class SummaryPrefs extends ConsentRecords {
  /** The member's row, made empty (as the role has it) when there is none. */
  @InjectTransactionManager()
  protected async ensureSummaryPref_(
    userId: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<void> {
    const manager = sharedContext.transactionManager as Executor
    await manager.execute(
      `INSERT INTO staff_summary_pref (id, user_id) VALUES (?, ?)
       ON CONFLICT (user_id) WHERE deleted_at IS NULL DO NOTHING`,
      [generateEntityId(undefined, "ssum"), userId]
    )
  }

  /** The member's word and language; what is left out stays. */
  async saveSummaryPref(
    userId: string,
    values: { subscribed?: boolean | null; locale?: string }
  ): Promise<SummaryPrefRow> {
    await this.ensureSummaryPref_(userId)
    const [row] = await this.listStaffSummaryPrefs({ user_id: userId }, { take: 1 })
    if (!row) {
      throw new Error("messaging: summary preference not made")
    }
    if (Object.keys(values).length > 0) {
      await this.updateStaffSummaryPrefs({ id: row.id, ...values })
    }
    return { ...(row as unknown as SummaryPrefRow), ...values }
  }

  /** A member off the team: their row goes for good (docs/kvkk-envanter.md §4). */
  async forgetSummaryPref(userId: string): Promise<void> {
    const rows = await this.listStaffSummaryPrefs(
      { user_id: userId },
      { select: ["id"], take: null, withDeleted: true }
    )
    if (rows.length > 0) {
      await this.deleteStaffSummaryPrefs(rows.map((row) => row.id))
    }
  }

  /** The rows of these members; a member without one is not in the map. */
  async summaryPrefsOf(userIds: readonly string[]): Promise<Map<string, SummaryPrefRow>> {
    if (userIds.length === 0) {
      return new Map()
    }
    const rows = (await this.listStaffSummaryPrefs(
      { user_id: [...userIds] },
      {
        select: ["user_id", "subscribed", "locale", "last_daily", "last_weekly"],
        take: null,
      }
    )) as unknown as SummaryPrefRow[]
    return new Map(rows.map((row) => [row.user_id, row]))
  }

  /**
   * Takes `period` of `kind` for the member when it is later than the
   * last one sent: the last one before it, or `undefined` when the period
   * went already (or a run is sending it now).
   */
  @InjectTransactionManager()
  async claimSummaryPeriod(
    userId: string,
    kind: SummaryKind,
    period: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<{ previous: string | null } | undefined> {
    await this.ensureSummaryPref_(userId, sharedContext)
    const column = COLUMN[kind]
    const manager = sharedContext.transactionManager as Executor
    const rows = (await manager.execute(
      `UPDATE staff_summary_pref AS pref SET ${column} = ?, updated_at = now()
       FROM (SELECT id, ${column} AS previous FROM staff_summary_pref
             WHERE user_id = ? AND deleted_at IS NULL FOR UPDATE) AS before
       WHERE pref.id = before.id AND (before.previous IS NULL OR before.previous < ?)
       RETURNING before.previous AS previous`,
      [period, userId, period]
    )) as { previous: string | null }[]
    const [row] = rows
    return row ? { previous: row.previous ?? null } : undefined
  }

  /** Gives a claimed period back after its send failed: the next run tries it again. */
  @InjectTransactionManager()
  async releaseSummaryPeriod(
    userId: string,
    kind: SummaryKind,
    period: string,
    previous: string | null,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<void> {
    const column = COLUMN[kind]
    const manager = sharedContext.transactionManager as Executor
    await manager.execute(
      `UPDATE staff_summary_pref SET ${column} = ?, updated_at = now()
       WHERE user_id = ? AND ${column} = ? AND deleted_at IS NULL`,
      [previous, userId, period]
    )
  }
}
