import type { Executor } from "./sql"
import { MARKET } from "./sql"

/** What a claim hands back: the row as it stands now, never as read before it (review C1-3). */
/** A row the retry list reads again. */
export interface RetryRow {
  id: string
  remote_order_number: string
  state: string
}

export interface ClaimedOrder {
  id: string
  order_id: string | null
}

/**
 * Takes an order row for one import (review C2): a conditional UPDATE, so of
 * two runs reading the same awaiting order only one places it. A claim older
 * than `staleBefore` (its run died) may be taken again; a failed row only
 * once its wait (`retry_after`) is over. The row when ours, else null.
 */
export async function claimOrderImport(
  m: Executor,
  id: string,
  staleBefore: Date
): Promise<ClaimedOrder | null> {
  const rows = (await m.execute(
    `UPDATE marketplace_order SET state = 'importing', updated_at = now()
      WHERE id = ? AND deleted_at IS NULL
        AND (state IN ('awaiting', 'unmatched')
             OR (state = 'failed' AND (retry_after IS NULL OR retry_after <= now()))
             OR (state = 'importing' AND updated_at < ?))
      RETURNING id, order_id`,
    [id, staleBefore]
  )) as ClaimedOrder[]
  return Array.isArray(rows) && rows[0] ? rows[0] : null
}

/**
 * One more attempt that came to nothing (a failed import, an empty read):
 * counted, and the row waits before the next one, 5 min doubling to 6 h.
 * `failed` marks the row so (an import); without it the state stays. The
 * count after it.
 */
export async function noteOrderAttempt(m: Executor, id: string, failed: boolean): Promise<number> {
  const rows = (await m.execute(
    `UPDATE marketplace_order
        SET import_attempts = import_attempts + 1,
            retry_after = now() + LEAST(power(2, LEAST(import_attempts, 7)), 72) * interval '5 minutes',
            state = CASE WHEN CAST(? AS boolean) THEN 'failed' ELSE state END,
            updated_at = now()
      WHERE id = ? AND deleted_at IS NULL
      RETURNING import_attempts`,
    [failed, id]
  )) as { import_attempts: number | string }[]
  return Number(rows[0]?.import_attempts ?? 0)
}

/**
 * Orders read again a run, the longest untouched first: unmatched and failed
 * ones whose wait is over and that have attempts left, and an import whose
 * run died (`importing` older than `staleBefore`, review C1-2).
 */
export async function ordersToRetry(
  m: Executor,
  channel: string,
  options: { staleBefore: Date; maxAttempts: number; take: number }
): Promise<RetryRow[]> {
  return (await m.execute(
    `SELECT id, remote_order_number, state FROM marketplace_order
      WHERE channel = ? AND market = ? AND deleted_at IS NULL
        AND ((state IN ('unmatched', 'failed') AND import_attempts < ?
              AND (retry_after IS NULL OR retry_after <= now()))
             OR (state = 'importing' AND updated_at < ? AND import_attempts < ?))
      ORDER BY updated_at ASC LIMIT ?`,
    [channel, MARKET, options.maxAttempts, options.staleBefore, options.maxAttempts, options.take]
  )) as RetryRow[]
}
