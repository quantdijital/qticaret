import type { MedusaContainer } from "@medusajs/framework/types"
import { erasedEmail } from "../../lib/compliance/retention"
import { erasedEmailKeyOf } from "../../lib/migration/erased"
import {
  checkedLegacyFull,
  erasedLegacyFull,
  legacyWriteOf,
} from "../../lib/migration/legacy-order-rules"
import type { SourceOrder, StepProblem, StepProgress } from "../../lib/migration/types"
import { MIGRATION_MODULE } from "../../modules/migration"
import type MigrationModuleService from "../../modules/migration/service"
import type { LegacyOrderInput } from "../../modules/migration/service"

type Container = Pick<MedusaContainer, "resolve">

const BATCH = 100

const emailKey = (email: string) => email.trim().toLowerCase()

/** Where an erased person's old order points instead of them (the erased-address pattern). */
export const ERASED_ORDER_EMAIL = erasedEmail("arsiv")

export interface OrderCounts {
  read: number
  added: number
  updated: number
  /** Written in erased form: their person was erased here (KVKK). */
  erased: number
}

/**
 * An old order as the archive takes it; one sent from an erased person's
 * e-mail is written in erased form: the money record (number, date,
 * amounts, lines) stays, none of their data (no customer, the erased
 * address, no note, the detail erased), marked so no run fills it again.
 */
function inputOf(
  order: SourceOrder,
  customerIds: ReadonlyMap<string, string>,
  erased: boolean,
  now: Date
): LegacyOrderInput {
  const email = order.customer_email ? emailKey(order.customer_email) : null
  const base = {
    source_key: order.source_key,
    number: order.number,
    placed_at: order.created_at,
    currency_code: order.currency,
    total: order.total,
    status: order.status,
    lines: order.lines,
  }
  if (!erased) {
    // The account that placed it first (its own key), else the order's e-mail
    const byKey = order.customer_source_key ? customerIds.get(order.customer_source_key) : undefined
    return {
      ...base,
      customer_id: byKey ?? (email ? (customerIds.get(email) ?? null) : null),
      email,
      full: order.full ?? null,
    }
  }
  return {
    ...base,
    customer_id: null,
    email: ERASED_ORDER_EMAIL,
    full: order.full ? erasedLegacyFull(order.full) : null,
    erased_at: now,
  }
}

/**
 * The source's orders as orders of the old platform (adr/0042 §4), each
 * to its customer by e-mail; never live orders here. Kept once: a run
 * again adds the ones it had not kept and brings a kept one up to date
 * only when the source changed it since (a source that reads whole
 * orders; others only add). An order of a person erased here (by their
 * e-mail's digest, a guest's too) is written in erased form, and a kept
 * erased one never filled again. A malformed order is left out as a
 * problem, the rest written. Counts would be, in a dry run.
 */
export async function migrateOrders(
  container: Container,
  source: string,
  orders: readonly SourceOrder[],
  customerIds: ReadonlyMap<string, string>,
  apply: boolean,
  progress: StepProgress,
  /** Orders (by source key) whose account was erased here: written in erased form too. */
  erasedOrders: ReadonlySet<string> = new Set()
): Promise<OrderCounts & { problems: StepProblem[] }> {
  const migration = container.resolve<MigrationModuleService>(MIGRATION_MODULE)
  const counts: OrderCounts = { read: orders.length, added: 0, updated: 0, erased: 0 }
  const problems: StepProblem[] = []
  const now = new Date()
  for (let start = 0; start < orders.length; start += BATCH) {
    const slice = orders.slice(start, start + BATCH)
    const digests = new Map(
      slice.flatMap((order) =>
        order.customer_email ? [[order.source_key, erasedEmailKeyOf(order.customer_email)]] : []
      )
    )
    const gone = await migration.erasedAmong([...digests.values()])
    const batch = slice.map((order) => {
      const digest = digests.get(order.source_key)
      const erased =
        erasedOrders.has(order.source_key) || (digest !== undefined && gone.has(digest))
      return inputOf(order, customerIds, erased, now)
    })
    const kept = await migration.legacyOrderStamps(
      source,
      batch.map((order) => order.source_key)
    )
    const writes = batch.filter(
      (order) => legacyWriteOf(kept.get(order.source_key), order) !== "keep"
    )
    if (!apply) {
      const refused = writes.flatMap((order) => {
        const code = order.full ? checkedLegacyFull(order.full).refused : undefined
        return code ? [{ source_key: order.source_key, key: code }] : []
      })
      const valid = writes.filter(
        (order) => !refused.some((r) => r.source_key === order.source_key)
      )
      problems.push(...refused)
      counts.added += valid.filter((order) => !kept.has(order.source_key)).length
      counts.updated += valid.filter((order) => kept.has(order.source_key)).length
      counts.erased += valid.filter((order) => order.erased_at).length
    } else if (writes.length > 0) {
      // Decided again under lock: a row erased or changed meanwhile is left as it is
      const done = await migration.upsertLegacyOrders(source, writes)
      counts.added += done.added
      counts.updated += done.updated
      const refused = new Set(done.refused.map((row) => row.source_key))
      counts.erased += writes.filter(
        (order) => order.erased_at && !refused.has(order.source_key)
      ).length
      problems.push(...done.refused.map((row) => ({ source_key: row.source_key, key: row.code })))
    }
    await progress(Math.min(start + BATCH, orders.length), orders.length)
  }
  return { ...counts, problems }
}
