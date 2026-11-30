import type { SupportCategory } from "@qticaret/types/control-plane"

/** The transaction's connection as the module's raw statements use it. */
export interface Executor {
  execute: (sql: string, params: unknown[]) => Promise<unknown>
}

export const rowsOf = async <T>(manager: Executor, sql: string, params: unknown[]): Promise<T[]> =>
  (await manager.execute(sql, params)) as T[]

export type Side = "shop" | "staff"

/** A request as the module's statements return it (times as the driver gives them). */
export interface SupportRequestRow {
  id: string
  number: number
  tenant_id: string
  subject: string
  category: SupportCategory
  status: "open" | "closed"
  last_public_from: Side
  opened_by_id: string
  opened_by_name: string
  assignee_id: string | null
  last_message_at: Date | string
  last_shop_at: Date | string
  last_staff_at: Date | string | null
  shop_read_at: Date | string | null
  staff_read_at: Date | string | null
  closed_at: Date | string | null
  message_count: number
  created_at: Date | string
}

export interface SupportMessageRow {
  id: string
  request_id: string
  side: Side
  internal: boolean
  author_id: string
  author_name: string
  body: string
  created_at: Date | string
}

export const REQUEST_COLUMNS = `id, number, tenant_id, subject, category, status, last_public_from,
  opened_by_id, opened_by_name, assignee_id, last_message_at, last_shop_at, last_staff_at,
  shop_read_at, staff_read_at, closed_at, message_count, created_at`

export const MESSAGE_COLUMNS = `id, request_id, side, internal, author_id, author_name, body, created_at`

/** An ISO time from what the driver gave. */
export const iso = (value: Date | string): string => new Date(value).toISOString()

export const isoOrNull = (value: Date | string | null): string | null =>
  value === null ? null : iso(value)

const DAY_MS = 24 * 60 * 60 * 1000
// Turkey keeps UTC+3 all year
const ISTANBUL_OFFSET_MS = 3 * 60 * 60 * 1000

/**
 * The start of `now`'s day in Istanbul, as an instant. A workflow's input
 * reaches its step serialized, so a `Date` given to the workflow arrives as
 * its ISO text: both are taken.
 */
export function istanbulDayStart(now: Date | string): Date {
  const local = new Date(now).getTime() + ISTANBUL_OFFSET_MS
  return new Date(Math.floor(local / DAY_MS) * DAY_MS - ISTANBUL_OFFSET_MS)
}
