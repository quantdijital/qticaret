import type { Executor } from "./sql"

/**
 * Takes an order row for one import (review C2): a conditional UPDATE, so of
 * two runs reading the same awaiting order only one places it. A claim older
 * than `staleBefore` (its run died) may be taken again. True when ours.
 */
export async function claimOrderImport(
  m: Executor,
  id: string,
  staleBefore: Date
): Promise<boolean> {
  const rows = (await m.execute(
    `UPDATE marketplace_order SET state = 'importing', updated_at = now()
      WHERE id = ? AND deleted_at IS NULL
        AND (state IN ('awaiting', 'unmatched', 'failed')
             OR (state = 'importing' AND updated_at < ?))
      RETURNING id`,
    [id, staleBefore]
  )) as unknown[]
  return Array.isArray(rows) && rows.length > 0
}
