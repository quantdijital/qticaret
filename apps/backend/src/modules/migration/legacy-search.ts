import type { LegacyOrderStatus } from "../../lib/migration/legacy-order"
import type { Executor } from "./legacy-orders"

/**
 * The archive's page across every customer (adr/0042 §4, the panel's
 * Siparişler > Önceki platform): which rows, in which order, how many. The
 * rows themselves are then read through the module's own list, so the
 * answer's fields stay the read routes' allow-list.
 *
 * A search matches the order's number on every row; the people in it
 * (the order's e-mail exactly, the billing name in the detail, the
 * customers the caller found by name or e-mail) only on rows not erased
 * (KVKK): an erased person is never found by what named them.
 */
export interface LegacyArchiveFilter {
  /** Trimmed, at most 100 characters; empty is no search. */
  q?: string | undefined
  /** Customers whose name or e-mail matched `q` (the customer module's own search). */
  customer_ids?: readonly string[] | undefined
  status_code?: LegacyOrderStatus | undefined
}

export interface LegacyArchiveHit {
  id: string
  /** The billing name the old order carried; null when erased or not kept. */
  billing_name: string | null
}

// The billing name as one text: what a search for "Ayşe Yılmaz" meets
const BILLING_NAME = `NULLIF(TRIM(CONCAT_WS(' ', detail->'billing'->>'first_name', detail->'billing'->>'last_name')), '')`

/** `%`, `_` and `\` taken as themselves inside an ILIKE pattern. */
export const likeText = (text: string): string => text.replace(/[\\%_]/g, (c) => `\\${c}`)

/** The WHERE clause and its values; the values are always bound, never written into the SQL. */
export function archiveWhere(filter: LegacyArchiveFilter): { sql: string; params: unknown[] } {
  const parts = ["deleted_at IS NULL"]
  const params: unknown[] = []
  if (filter.status_code) {
    parts.push("status_code = ?")
    params.push(filter.status_code)
  }
  const q = filter.q?.trim() ?? ""
  if (q !== "") {
    const pattern = `%${likeText(q)}%`
    const people = ["LOWER(email) = ?", `${BILLING_NAME} ILIKE ?`]
    const peopleParams: unknown[] = [q.toLowerCase(), pattern]
    const ids = filter.customer_ids ?? []
    if (ids.length > 0) {
      people.push(`customer_id IN (${ids.map(() => "?").join(", ")})`)
      peopleParams.push(...ids)
    }
    parts.push(`(number ILIKE ? OR (erased_at IS NULL AND (${people.join(" OR ")})))`)
    params.push(pattern, ...peopleParams)
  }
  return { sql: parts.join(" AND "), params }
}

/**
 * How long one archive query may run: a search scans the detail's billing
 * names (no index on them), so a large archive cannot hold a connection.
 * Set for the caller's transaction only (`SET LOCAL`); past it Postgres
 * cancels the query and the read answers an error.
 */
export const ARCHIVE_STATEMENT_TIMEOUT = "5s"

/**
 * One page, newest first; equal dates by id, so pages never overlap or
 * skip. `manager` must be in a transaction, which bounds the time limit.
 */
export async function archivePage(
  manager: Executor,
  filter: LegacyArchiveFilter,
  page: { limit: number; offset: number }
): Promise<{ hits: LegacyArchiveHit[]; count: number }> {
  const where = archiveWhere(filter)
  // A constant, never a request's value: SET takes no bound parameter
  await manager.execute(`SET LOCAL statement_timeout = '${ARCHIVE_STATEMENT_TIMEOUT}'`, [])
  // One after the other: a transaction is one connection
  const counted = (await manager.execute(
    `SELECT COUNT(*)::int AS count FROM legacy_order WHERE ${where.sql}`,
    where.params
  )) as { count: number | string }[]
  const rows = (await manager.execute(
    `SELECT id, CASE WHEN erased_at IS NULL THEN ${BILLING_NAME} END AS billing_name
     FROM legacy_order WHERE ${where.sql}
     ORDER BY placed_at DESC, id DESC LIMIT ? OFFSET ?`,
    [...where.params, page.limit, page.offset]
  )) as { id: string; billing_name: string | null }[]
  return {
    hits: rows.map((row) => ({ id: row.id, billing_name: row.billing_name ?? null })),
    count: Number(counted[0]?.count ?? 0),
  }
}
