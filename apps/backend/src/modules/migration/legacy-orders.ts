import { MedusaError } from "@medusajs/framework/utils"
import { LEGACY_AMOUNT, cleanText } from "../../lib/migration/legacy-order"
import type { LegacyOrderFull } from "../../lib/migration/legacy-order"
import { checkedLegacyFull, legacyWriteOf } from "../../lib/migration/legacy-order-rules"
import type { LegacyOrderRefusal, LegacyOrderStamp } from "../../lib/migration/legacy-order-rules"
import type { LegacyOrderInput } from "./types"

/**
 * The archive's writes (adr/0042 §4), apart from the service: the kept
 * rows a run decides on (`legacyWriteOf`), the row an order is written as
 * and the write itself.
 */

export interface Executor {
  execute: (sql: string, params: unknown[]) => Promise<unknown>
}

/** A kept old order: its row, its customer, its stamp. */
export type KeptLegacyOrder = LegacyOrderStamp & { id: string; customer_id: string | null }

/** What a write did: added, updated, and the orders it refused with why (codes only). */
export interface LegacyUpsertResult {
  added: number
  updated: number
  refused: { source_key: string; code: LegacyOrderRefusal }[]
}

// Keys read or rows written in one statement at most
const CHUNK = 200

/**
 * A source's kept orders by key; `lock` holds them for the transaction
 * (`FOR UPDATE`). Erased: `erased_at`, or the erased e-mail of a row
 * erased before that column (backfilled by the migration; checked too).
 */
export async function stampsOf(
  manager: Executor,
  source: string,
  keys: readonly string[],
  lock: boolean
): Promise<Map<string, KeptLegacyOrder>> {
  const found = new Map<string, KeptLegacyOrder>()
  for (let start = 0; start < keys.length; start += CHUNK) {
    const chunk = keys.slice(start, start + CHUNK)
    const rows = (await manager.execute(
      `SELECT id, source_key, customer_id, source_modified_at,
              (erased_at IS NOT NULL OR email LIKE 'anonim-%@kvkk.invalid') AS erased
       FROM legacy_order
       WHERE source = ? AND source_key IN (${chunk.map(() => "?").join(", ")})
         AND deleted_at IS NULL${lock ? " FOR UPDATE" : ""}`,
      [source, ...chunk]
    )) as {
      id: string
      source_key: string
      customer_id: string | null
      source_modified_at: Date | string | null
      erased: boolean
    }[]
    for (const row of rows) {
      found.set(row.source_key, {
        id: row.id,
        customer_id: row.customer_id,
        source_modified_at: row.source_modified_at ? new Date(row.source_modified_at) : null,
        erased: row.erased,
      })
    }
  }
  return found
}

/** An amount as the bigNumber takes it: the checked text kept exact, anything else as before. */
const amountOf = (value: string): string | number =>
  LEGACY_AMOUNT.test(value) ? value : Number(value)

const cleanOrNull = (value: string | null) => (value === null ? null : cleanText(value))

/** The long form's columns; null each for an order in the short form. */
function fullColumns(full: LegacyOrderFull | null) {
  return {
    status_code: full?.status_code ?? null,
    source_status: full?.source_status ?? null,
    subtotal: full?.subtotal ?? null,
    discount_total: full?.discount_total ?? null,
    shipping_total: full?.shipping_total ?? null,
    fee_total: full?.fee_total ?? null,
    tax_total: full?.tax_total ?? null,
    refunded_total: full?.refunded_total ?? null,
    prices_include_tax: full?.prices_include_tax ?? null,
    payment_method: full?.payment_method ?? null,
    shipping_method: full?.shipping_method ?? null,
    customer_note: full?.customer_note ?? null,
    paid_at: full?.paid_at ?? null,
    completed_at: full?.completed_at ?? null,
    source_modified_at: full?.source_modified_at ?? null,
    detail: full?.detail ?? null,
  }
}

/**
 * The row an old order is written as (texts cleaned; `lines` keeps its
 * short form, `{ lines }`), or why it is refused: the long form is
 * checked here too, so a source that skipped `fitLegacyDetail` never
 * stores an unbounded or malformed detail.
 */
export function legacyRowOf(order: LegacyOrderInput) {
  const { full, erased_at, ...short } = order
  const checked = full ? checkedLegacyFull(full) : { full: null, refused: undefined }
  if (checked.refused) {
    return { refused: checked.refused }
  }
  return {
    row: {
      ...short,
      number: cleanText(order.number),
      status: cleanText(order.status),
      total: amountOf(order.total),
      lines: {
        lines: order.lines.map((line) => ({
          ...line,
          title: cleanText(line.title),
          sku: cleanOrNull(line.sku),
        })),
      },
      erased_at: erased_at ?? null,
      ...fullColumns(checked.full ?? null),
    },
  }
}

type Row = Exclude<ReturnType<typeof legacyRowOf>["row"], undefined>

/** The service's own writes, in its transaction. */
export interface LegacyWriter {
  create: (rows: (Row & { source: string })[]) => Promise<unknown>
  update: (rows: (Row & { id: string })[]) => Promise<unknown>
}

/**
 * Adds the orders not kept, updates the kept ones a newer source change
 * reaches (`legacyWriteOf`), leaves erased ones; kept rows locked while
 * decided. A malformed order is refused by itself, the rest written. A
 * database error comes back as a code only: no SQL, no e-mail or address.
 */
export async function upsertLegacyRows(
  manager: Executor,
  writer: LegacyWriter,
  source: string,
  orders: readonly LegacyOrderInput[]
): Promise<LegacyUpsertResult> {
  const result: LegacyUpsertResult = { added: 0, updated: 0, refused: [] }
  // A key met twice in one call is one order: its last
  const unique = [...new Map(orders.map((order) => [order.source_key, order])).values()]
  const ready: { order: LegacyOrderInput; row: Row }[] = []
  for (const order of unique) {
    const prepared = legacyRowOf(order)
    if (prepared.row) {
      ready.push({ order, row: prepared.row })
    } else {
      result.refused.push({ source_key: order.source_key, code: prepared.refused })
    }
  }
  for (let start = 0; start < ready.length; start += CHUNK) {
    const chunk = ready.slice(start, start + CHUNK)
    const keys = chunk.map(({ order }) => order.source_key)
    const kept = await stampsOf(manager, source, keys, true)
    const fresh = chunk.filter(({ order }) => !kept.has(order.source_key))
    const stale = chunk.flatMap(({ order, row }) => {
      const was = kept.get(order.source_key)
      return was && legacyWriteOf(was, order) === "update" ? [{ was, row }] : []
    })
    try {
      if (fresh.length > 0) {
        await writer.create(fresh.map(({ row }) => ({ source, ...row })))
      }
      if (stale.length > 0) {
        await writer.update(
          stale.map(({ was, row }) => ({
            ...row,
            id: was.id,
            // A customer the shop tied it to here (an account merge) keeps it
            customer_id: was.customer_id ?? row.customer_id,
          }))
        )
      }
    } catch {
      // The driver's message carries the statement's values (e-mails, addresses): never passed on
      throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "migration.order_write_failed")
    }
    result.added += fresh.length
    result.updated += stale.length
  }
  return result
}
