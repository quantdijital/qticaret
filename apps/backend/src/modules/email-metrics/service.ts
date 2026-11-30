import type { EntityManager } from "@medusajs/framework/mikro-orm/knex"
import type { Context } from "@medusajs/framework/types"
import {
  InjectManager,
  InjectTransactionManager,
  MedusaContext,
  MedusaService,
  generateEntityId,
} from "@medusajs/framework/utils"
import type { MetricCounts } from "../../lib/email-metrics/estimate"
import type { MarkKind } from "../../lib/email-metrics/token"
import { EmailEngagement } from "./models/email-engagement"

/** Which counter a message adds to: a campaign, or an automation's month. */
export interface MetricTarget {
  key: string
  source: "campaign" | "automation"
  /** The campaign's id, or the template's name. */
  ref: string
  /** `YYYY-MM` for an automation; null for a campaign. */
  period: string | null
}

export interface MetricRow extends MetricCounts {
  key: string
  source: "campaign" | "automation"
  ref: string
  period: string | null
}

interface RawMetricRow {
  key: string
  source: "campaign" | "automation"
  ref: string
  period: string | null
  sent: string | number
  opens: string | number
  clicks: string | number
  open_marks: string | number
  click_marks: string | number
}

const managerOf = (context: Context, purpose: string): EntityManager => {
  const manager = (context.transactionManager ?? context.manager) as EntityManager | undefined
  if (!manager) {
    throw new Error(`email-metrics: ${purpose} needs a manager`)
  }
  return manager
}

// The columns come from these fixed maps, never from a request
const COUNT_COLUMN: Readonly<Record<MarkKind, string>> = { open: "opens", click: "clicks" }
const MARKS_COLUMN: Readonly<Record<MarkKind, string>> = {
  open: "open_marks",
  click: "click_marks",
}

const rowOf = (row: RawMetricRow): MetricRow => ({
  key: row.key,
  source: row.source,
  ref: row.ref,
  period: row.period,
  sent: Number(row.sent),
  opens: Number(row.opens),
  clicks: Number(row.clicks),
  open_marks: Number(row.open_marks),
  click_marks: Number(row.click_marks),
})

/**
 * Marketing e-mail measurement (docs/27 M5): counters by campaign or by
 * automation and month, numbers only, each change one statement so two
 * opens at once never lose one; and the opt-in person-level rows.
 */
class EmailMetricsModuleService extends MedusaService({ EmailEngagement }) {
  /** One measured message sent: its counter made by the first. */
  @InjectTransactionManager()
  async countSent(target: MetricTarget, @MedusaContext() sharedContext: Context = {}) {
    await managerOf(sharedContext, "a send").execute(
      `INSERT INTO email_metric (key, source, ref, period, sent) VALUES (?, ?, ?, ?, 1)
       ON CONFLICT (key) DO UPDATE SET sent = email_metric.sent + 1, updated_at = now()`,
      [target.key, target.source, target.ref, target.period]
    )
  }

  /**
   * One open or click: the total goes up, and the distinct marks when the
   * message's slot was not yet marked. Nothing for a counter no message
   * made (the token was signed, but its counter is gone or never was).
   */
  @InjectTransactionManager()
  async countMark(
    key: string,
    kind: MarkKind,
    slot: number,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<void> {
    const total = COUNT_COLUMN[kind]
    const marks = MARKS_COLUMN[kind]
    await managerOf(sharedContext, "a mark").execute(
      `WITH mark AS (
         INSERT INTO email_metric_mark (key, kind, slot)
         SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM email_metric WHERE key = ?)
         ON CONFLICT DO NOTHING RETURNING 1
       )
       UPDATE email_metric SET ${total} = ${total} + 1,
         ${marks} = ${marks} + (SELECT count(*) FROM mark), updated_at = now()
       WHERE key = ?`,
      [key, kind, slot, key, key]
    )
  }

  /** A person's open or click (opt-in only, the caller's gate): their row made or counted up. */
  @InjectTransactionManager()
  async noteEngagement(
    input: { metric_key: string; recipient_hash: string; kind: MarkKind },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<void> {
    await managerOf(sharedContext, "an engagement").execute(
      `INSERT INTO email_engagement (id, metric_key, recipient_hash, kind, count, first_at, last_at)
       VALUES (?, ?, ?, ?, 1, now(), now())
       ON CONFLICT (metric_key, recipient_hash, kind) WHERE deleted_at IS NULL
       DO UPDATE SET count = email_engagement.count + 1, last_at = now(), updated_at = now()`,
      [generateEntityId("", "emeng"), input.metric_key, input.recipient_hash, input.kind]
    )
  }

  /** The counters asked for, by key; a key without one is absent. */
  @InjectManager()
  async metricsOf(
    keys: readonly string[],
    @MedusaContext() sharedContext: Context = {}
  ): Promise<MetricRow[]> {
    if (keys.length === 0) {
      return []
    }
    const rows = await managerOf(sharedContext, "the counters").execute<RawMetricRow[]>(
      `SELECT key, source, ref, period, sent, opens, clicks, open_marks, click_marks
       FROM email_metric WHERE key IN (${keys.map(() => "?").join(", ")})`,
      [...keys]
    )
    return rows.map(rowOf)
  }

  /** The automations' counters for the months given. */
  @InjectManager()
  async automationMetrics(
    periods: readonly string[],
    @MedusaContext() sharedContext: Context = {}
  ): Promise<MetricRow[]> {
    if (periods.length === 0) {
      return []
    }
    const rows = await managerOf(sharedContext, "the automations").execute<RawMetricRow[]>(
      `SELECT key, source, ref, period, sent, opens, clicks, open_marks, click_marks
       FROM email_metric WHERE source = 'automation'
       AND period IN (${periods.map(() => "?").join(", ")})`,
      [...periods]
    )
    return rows.map(rowOf)
  }

  /**
   * Retention: person-level rows 90 days after their first event; the
   * distinct-estimate slots once their counter is old (the counts keep the
   * estimate, only later repeats of an old message count as new).
   */
  @InjectTransactionManager()
  async prune(
    engagementsBefore: Date,
    marksBefore: Date,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<{ engagements: number; marks: number }> {
    const manager = managerOf(sharedContext, "the pruning")
    const engagements = await manager.execute<unknown[]>(
      `DELETE FROM email_engagement WHERE first_at < ? RETURNING 1`,
      [engagementsBefore]
    )
    const marks = await manager.execute<unknown[]>(
      `DELETE FROM email_metric_mark WHERE created_at < ? RETURNING 1`,
      [marksBefore]
    )
    return { engagements: engagements.length, marks: marks.length }
  }

  /** For a KVKK erasure: every person-level row of these recipients, gone for good. */
  @InjectTransactionManager()
  async eraseRecipients(
    hashes: readonly string[],
    @MedusaContext() sharedContext: Context = {}
  ): Promise<number> {
    if (hashes.length === 0) {
      return 0
    }
    const rows = await managerOf(sharedContext, "an erasure").execute<unknown[]>(
      `DELETE FROM email_engagement WHERE recipient_hash IN (${hashes.map(() => "?").join(", ")})
       RETURNING 1`,
      [...hashes]
    )
    return rows.length
  }
}

export default EmailMetricsModuleService
