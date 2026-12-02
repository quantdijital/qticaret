import { generateEntityId } from "@medusajs/framework/utils"
import { nextAuthStreak } from "../../lib/marketplaces/issues"
import type { IssueSubject, IssueTrigger, MarketplaceIssue } from "../../lib/marketplaces/issues"
import type { Executor } from "./sql"

/**
 * The shared core's SQL (docs/entegrasyonlar/pazaryeri-standardi.md §3,
 * §4): the channel's state and bound instance, the 401/403 streak, the
 * issue list and each kind's last sync. Run inside the service's
 * transactions; the channel is text, checked by Zod at the edge.
 */

export type ChannelStateName =
  "active" | "paused" | "paused_zero" | "suspended_auth" | "suspended_plan"

export interface ChannelGate {
  state: ChannelStateName
  enabled: boolean
  bound_instance: string | null
  auth_failures: number
  auth_failing_since: Date | null
  auth_checked_at: Date | null
}

export interface IssueInput {
  subject_type: IssueSubject
  subject_id: string
  trigger: IssueTrigger
  issue: MarketplaceIssue
}

export interface RecordedIssue {
  id: string
  trigger_type: IssueTrigger
  notified_group_key: string | null
  attempts: number
}

export interface IssueRow {
  id: string
  channel: string
  market: string
  subject_type: IssueSubject
  subject_id: string
  code: string
  trigger_type: IssueTrigger
  remote_code: string | null
  text: string
  field: string | null
  transient: boolean
  attempts: number
  first_seen_at: Date
  last_seen_at: Date
  resolved_at: Date | null
}

export const ISSUE_FIELDS = `id, channel, market, subject_type, subject_id, code, trigger_type,
  remote_code, text, field, transient, attempts, first_seen_at, last_seen_at, resolved_at`

const rowsOf = <T>(result: unknown): T[] => result as T[]

/** The channel's row, made if missing (a channel connected before any refresh). */
async function ensureChannel(m: Executor, channel: string, market: string): Promise<void> {
  await m.execute(
    `INSERT INTO marketplace_channel (id, channel, market, enabled, created_at, updated_at)
     VALUES (?, ?, ?, false, now(), now())
     ON CONFLICT (channel, market) WHERE deleted_at IS NULL DO NOTHING`,
    [generateEntityId(undefined, "mpch"), channel, market]
  )
}

export async function readGate(
  m: Executor,
  channel: string,
  market: string,
  lock = false
): Promise<ChannelGate | null> {
  const [row] = rowsOf<ChannelGate>(
    await m.execute(
      `SELECT state, enabled, bound_instance, auth_failures, auth_failing_since, auth_checked_at
         FROM marketplace_channel WHERE channel = ? AND market = ? AND deleted_at IS NULL
         ${lock ? "FOR UPDATE" : ""}`,
      [channel, market]
    )
  )
  return row ?? null
}

/** Binds the channel to this instance (adr/0092 §10); the instance bound before, to put back. */
export async function bindInstance(
  m: Executor,
  channel: string,
  market: string,
  instance: string | null
): Promise<string | null> {
  await ensureChannel(m, channel, market)
  const before = await readGate(m, channel, market, true)
  await m.execute(
    `UPDATE marketplace_channel SET bound_instance = ?, auth_failures = 0,
            auth_failing_since = NULL,
            state = CASE WHEN state = 'suspended_auth' THEN 'active' ELSE state END,
            updated_at = now()
      WHERE channel = ? AND market = ? AND deleted_at IS NULL`,
    [instance, channel, market]
  )
  return before?.bound_instance ?? null
}

/** One more 401/403: the streak, and whether this one suspended the channel. */
export async function noteAuthFailure(
  m: Executor,
  channel: string,
  market: string,
  at: Date
): Promise<{ suspended: boolean; newly: boolean }> {
  await ensureChannel(m, channel, market)
  const gate = await readGate(m, channel, market, true)
  const { streak, suspend } = nextAuthStreak(
    { failures: gate?.auth_failures ?? 0, since: gate?.auth_failing_since ?? null },
    at
  )
  const already = gate?.state === "suspended_auth"
  await m.execute(
    `UPDATE marketplace_channel SET auth_failures = ?, auth_failing_since = ?,
            state = CASE WHEN ?::boolean THEN 'suspended_auth' ELSE state END,
            auth_checked_at = CASE WHEN ?::boolean THEN ? ELSE auth_checked_at END,
            updated_at = now()
      WHERE channel = ? AND market = ? AND deleted_at IS NULL`,
    [streak.failures, streak.since, suspend, suspend || already, at, channel, market]
  )
  return { suspended: suspend || already, newly: suspend && !already }
}

/** A call that worked: the streak ends; a suspended channel opens again. True when it was suspended. */
export async function noteAuthSuccess(
  m: Executor,
  channel: string,
  market: string
): Promise<boolean> {
  const gate = await readGate(m, channel, market, true)
  if (!gate || (gate.auth_failures === 0 && gate.state !== "suspended_auth")) {
    return false
  }
  await m.execute(
    `UPDATE marketplace_channel SET auth_failures = 0, auth_failing_since = NULL,
            state = CASE WHEN state = 'suspended_auth' THEN 'active' ELSE state END,
            updated_at = now()
      WHERE channel = ? AND market = ? AND deleted_at IS NULL`,
    [channel, market]
  )
  return gate.state === "suspended_auth"
}

/** Notes a suspended channel's try now (every thirty minutes, standard §3). */
export async function noteAuthCheck(m: Executor, channel: string, market: string, at: Date) {
  await m.execute(
    `UPDATE marketplace_channel SET auth_checked_at = ?, updated_at = now()
      WHERE channel = ? AND market = ? AND deleted_at IS NULL`,
    [at, channel, market]
  )
}

/**
 * The issues as seen now: a new row per subject and code, or the open one
 * seen again (one more attempt, the latest sentence).
 */
export async function upsertIssues(
  m: Executor,
  channel: string,
  market: string,
  items: readonly IssueInput[],
  at: Date
): Promise<RecordedIssue[]> {
  const recorded: RecordedIssue[] = []
  for (const item of items) {
    const { issue } = item
    const [row] = rowsOf<RecordedIssue>(
      await m.execute(
        `INSERT INTO marketplace_issue
           (id, channel, market, subject_type, subject_id, code, trigger_type, remote_code, text,
            field, transient, attempts, first_seen_at, last_seen_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, now(), now())
         ON CONFLICT (channel, market, subject_type, subject_id, code)
           WHERE resolved_at IS NULL AND deleted_at IS NULL
         DO UPDATE SET attempts = marketplace_issue.attempts + 1,
           last_seen_at = EXCLUDED.last_seen_at, text = EXCLUDED.text,
           remote_code = EXCLUDED.remote_code, field = EXCLUDED.field,
           transient = EXCLUDED.transient, trigger_type = EXCLUDED.trigger_type, updated_at = now()
         RETURNING id, trigger_type, notified_group_key, attempts`,
        [
          generateEntityId(undefined, "mpiss"),
          channel,
          market,
          item.subject_type,
          item.subject_id,
          issue.code,
          item.trigger,
          issue.remoteCode ?? null,
          issue.text,
          issue.field ?? null,
          issue.transient,
          at,
          at,
        ]
      )
    )
    if (row) {
      recorded.push(row)
    }
  }
  return recorded
}

/** Closes the subject's open issues (all of its codes, or these). */
export async function resolveIssues(
  m: Executor,
  channel: string,
  market: string,
  subject: {
    subject_type: IssueSubject
    subject_id?: string
    /** Many subjects at once (T-P4's sent listings). */
    subject_ids?: readonly string[]
    codes?: readonly string[]
  },
  at: Date
): Promise<number> {
  const params: unknown[] = [at, channel, market, subject.subject_type]
  let where = ""
  if (subject.subject_id !== undefined) {
    where += " AND subject_id = ?"
    params.push(subject.subject_id)
  }
  if (subject.subject_ids !== undefined) {
    if (subject.subject_ids.length === 0) {
      return 0
    }
    where += ` AND subject_id IN (${subject.subject_ids.map(() => "?").join(", ")})`
    params.push(...subject.subject_ids)
  }
  if (subject.codes && subject.codes.length > 0) {
    where += ` AND code IN (${subject.codes.map(() => "?").join(", ")})`
    params.push(...subject.codes)
  }
  const rows = rowsOf<unknown>(
    await m.execute(
      `UPDATE marketplace_issue SET resolved_at = ?, updated_at = now()
        WHERE channel = ? AND market = ? AND subject_type = ? AND resolved_at IS NULL
          AND deleted_at IS NULL${where} RETURNING id`,
      params
    )
  )
  return rows.length
}

/** Notes the sync of one kind: started, worked, or failed with its code. */
export async function noteSync(
  m: Executor,
  run: { channel: string; market: string; kind: string; interval_minutes: number },
  outcome: { started: true } | { ok: true } | { error: string },
  at: Date
): Promise<void> {
  const started = "started" in outcome
  const ok = "ok" in outcome
  const error = "error" in outcome ? outcome.error : null
  await m.execute(
    `INSERT INTO marketplace_sync_run
       (id, channel, market, kind, interval_minutes, last_started_at, last_success_at,
        last_failure_at, last_error, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, now(), now())
     ON CONFLICT (channel, market, kind) WHERE deleted_at IS NULL DO UPDATE SET
       interval_minutes = EXCLUDED.interval_minutes,
       last_started_at = COALESCE(EXCLUDED.last_started_at, marketplace_sync_run.last_started_at),
       last_success_at = COALESCE(EXCLUDED.last_success_at, marketplace_sync_run.last_success_at),
       last_failure_at = COALESCE(EXCLUDED.last_failure_at, marketplace_sync_run.last_failure_at),
       last_error = CASE WHEN ?::boolean THEN marketplace_sync_run.last_error
                         ELSE EXCLUDED.last_error END,
       updated_at = now()`,
    [
      generateEntityId(undefined, "mpsync"),
      run.channel,
      run.market,
      run.kind,
      run.interval_minutes,
      started ? at : null,
      ok ? at : null,
      error === null ? null : at,
      error,
      started,
    ]
  )
}
