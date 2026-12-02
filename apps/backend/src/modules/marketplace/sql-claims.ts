import type { Executor } from "./sql"

/**
 * T-P8's conditional moves (checklist #9): a claim leaves a status only if
 * it is still in it, a package takes a cancel only when none waits. Of the
 * panel and the job acting at once, one wins; the other reads null.
 */

/** Columns a move may write; anything else is refused before SQL is made. */
export const CLAIM_MOVE_COLUMNS = new Set([
  "status",
  "remote_status",
  "restock",
  "reject_reason_id",
  "reject_text",
  "decided_by",
  "decided_at",
  "decision_attempts",
  "decision_retry_after",
  "decision_error",
  "decision_sent_at",
  "record_state",
  "record_attempts",
  "record_retry_after",
  "record_error",
  "auto_accepted",
  "return_request_id",
])

export async function moveClaim(
  m: Executor,
  id: string,
  from: readonly string[],
  changes: Readonly<Record<string, unknown>>
): Promise<{ id: string } | null> {
  const columns = Object.keys(changes)
  if (
    from.length === 0 ||
    columns.length === 0 ||
    columns.some((column) => !CLAIM_MOVE_COLUMNS.has(column))
  ) {
    throw new Error("marketplace: a claim move names an unknown column")
  }
  const sets = columns.map((column) => `"${column}" = ?`).join(", ")
  const rows = (await m.execute(
    `UPDATE marketplace_claim SET ${sets}, updated_at = now()
      WHERE id = ? AND deleted_at IS NULL AND status IN (${from.map(() => "?").join(", ")})
      RETURNING id`,
    [...columns.map((column) => changes[column]), id, ...from]
  )) as { id: string }[]
  return Array.isArray(rows) && rows[0] ? rows[0] : null
}

/** The shop's cancel on a package, only when none waits; null when one does. */
export async function requestPackageCancel(
  m: Executor,
  id: string,
  request: Readonly<Record<string, unknown>>
): Promise<{ id: string } | null> {
  const rows = (await m.execute(
    `UPDATE marketplace_package
        SET cancel_request = ?::jsonb, cancel_attempts = 0, cancel_retry_after = NULL,
            cancel_error = NULL, updated_at = now()
      WHERE id = ? AND deleted_at IS NULL AND cancel_request IS NULL AND superseded_by IS NULL
      RETURNING id`,
    [JSON.stringify(request), id]
  )) as { id: string }[]
  return Array.isArray(rows) && rows[0] ? rows[0] : null
}
