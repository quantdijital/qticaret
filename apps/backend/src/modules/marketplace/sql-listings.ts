import type { Executor } from "./sql"

/**
 * A stock-price batch's lines taken back (PR #655 low finding): only the
 * lines still pointing at `ref` lose it, in one conditional UPDATE, so a
 * line a newer batch took in the meantime keeps its newer batch. The ids
 * taken, the ones the caller may settle.
 */
export async function releaseStockBatch(
  m: Executor,
  ref: string,
  ids: readonly string[]
): Promise<string[]> {
  if (ids.length === 0) {
    return []
  }
  const rows = (await m.execute(
    `UPDATE marketplace_listing SET stock_batch_ref = NULL, updated_at = now()
      WHERE stock_batch_ref = ? AND deleted_at IS NULL AND id IN (${ids.map(() => "?").join(", ")})
      RETURNING id`,
    [ref, ...ids]
  )) as { id: string }[]
  return Array.isArray(rows) ? rows.map((row) => row.id) : []
}
