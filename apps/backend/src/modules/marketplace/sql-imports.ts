import type { Executor } from "./sql"

/**
 * The product import's statements that must be one (adr/0092 Ek
 * 2026-12-03): an item claimed by one job at a time (a dead job's claim
 * taken over after `staleBefore`, the attempts counted and capped), and a
 * run's counts read in one pass.
 */

export interface ClaimedItem {
  id: string
  attempts: number
}

/**
 * The run's next item to work: pending, chosen (`create` or `link`), not
 * claimed by a live job. Its attempt counted; null when none is left.
 */
export async function claimImportItem(
  m: Executor,
  runId: string,
  staleBefore: Date
): Promise<ClaimedItem | null> {
  const rows = (await m.execute(
    `UPDATE marketplace_import_item SET claimed_at = now(), attempts = attempts + 1, updated_at = now()
      WHERE id = (
        SELECT id FROM marketplace_import_item
         WHERE run_id = ? AND deleted_at IS NULL AND status = 'pending'
           AND action IN ('create', 'link')
           AND (claimed_at IS NULL OR claimed_at < ?)
         ORDER BY created_at, id
         LIMIT 1
         FOR UPDATE SKIP LOCKED)
      RETURNING id, attempts`,
    [runId, staleBefore]
  )) as ClaimedItem[]
  return Array.isArray(rows) && rows[0] ? rows[0] : null
}

export interface ImportCountsRow {
  total: number
  variants: number
  create: number
  link: number
  skip: number
  conflict: number
  selected: number
  unresolved: number
  done: number
  failed: number
  skipped: number
  pending: number
  created_products: number
  linked_products: number
  image_failures: number
  /** Items whose listings wait for the shop's stock choice (`stock_mismatch`). */
  stock_mismatch: number
  /** Items by the shop's choice, whatever their status (the confirm dialog's numbers). */
  action_create: number
  action_link: number
  action_skip: number
  action_unresolved: number
}

/** A run's counts, every one from its items. */
export async function importCounts(m: Executor, runId: string): Promise<ImportCountsRow> {
  const rows = (await m.execute(
    `SELECT count(*)::int AS total,
            coalesce(sum(variant_count), 0)::int AS variants,
            count(*) FILTER (WHERE decision = 'create')::int AS "create",
            count(*) FILTER (WHERE decision = 'link')::int AS link,
            count(*) FILTER (WHERE decision = 'skip')::int AS skip,
            count(*) FILTER (WHERE decision = 'conflict')::int AS conflict,
            count(*) FILTER (WHERE status = 'pending' AND action IN ('create', 'link'))::int AS selected,
            count(*) FILTER (WHERE status = 'pending' AND action IS NULL)::int AS unresolved,
            count(*) FILTER (WHERE status = 'done')::int AS done,
            count(*) FILTER (WHERE status = 'failed')::int AS failed,
            count(*) FILTER (WHERE status = 'skipped')::int AS skipped,
            count(*) FILTER (WHERE status = 'pending')::int AS pending,
            count(*) FILTER (WHERE status = 'done' AND action = 'create')::int AS created_products,
            count(*) FILTER (WHERE status = 'done' AND action = 'link')::int AS linked_products,
            count(*) FILTER (WHERE warnings @> '["image_failed"]'::jsonb)::int AS image_failures,
            count(*) FILTER (WHERE warnings @> '["stock_mismatch"]'::jsonb)::int AS stock_mismatch,
            count(*) FILTER (WHERE action = 'create')::int AS action_create,
            count(*) FILTER (WHERE action = 'link')::int AS action_link,
            count(*) FILTER (WHERE action = 'skip')::int AS action_skip,
            count(*) FILTER (WHERE action IS NULL)::int AS action_unresolved
       FROM marketplace_import_item
      WHERE run_id = ? AND deleted_at IS NULL`,
    [runId]
  )) as ImportCountsRow[]
  const row = rows[0]
  if (!row) {
    throw new Error("marketplace: import counts unreadable")
  }
  return row
}

/** The run's items carrying a warning (the items list's `warning` filter), at most `cap`. */
export async function importItemsWithWarning(
  m: Executor,
  runId: string,
  warning: string,
  cap: number
): Promise<string[]> {
  const rows = (await m.execute(
    `SELECT id FROM marketplace_import_item
      WHERE run_id = ? AND deleted_at IS NULL AND warnings @> ?::jsonb
      ORDER BY created_at, id
      LIMIT ?`,
    [runId, JSON.stringify([warning]), cap]
  )) as { id: string }[]
  return Array.isArray(rows) ? rows.map((row) => row.id) : []
}
