import { legacyOrderDetailSchema } from "../../lib/migration/legacy-order"
import type { LegacyOrderFull } from "../../lib/migration/legacy-order"
import type { LegacyOrderStamp } from "../../lib/migration/legacy-order"
import type { LegacyOrderInput } from "./types"

/**
 * The archive's writes (adr/0042 §4), apart from the service: the kept
 * rows a run decides on (`legacyWriteOf`) and the row an order is written as.
 */

export interface Executor {
  execute: (sql: string, params: unknown[]) => Promise<unknown>
}

/** A kept old order: its row, its customer, its stamp. */
export type KeptLegacyOrder = LegacyOrderStamp & { id: string; customer_id: string | null }

// Keys read in one statement at most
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

const amountOf = (value: string | null | undefined) =>
  value === null || value === undefined ? null : Number(value)

/** The long form's columns; null each for an order in the short form. */
function fullColumns(full: LegacyOrderFull | null) {
  return {
    status_code: full?.status_code ?? null,
    source_status: full?.source_status ?? null,
    subtotal: amountOf(full?.subtotal),
    discount_total: amountOf(full?.discount_total),
    shipping_total: amountOf(full?.shipping_total),
    fee_total: amountOf(full?.fee_total),
    tax_total: amountOf(full?.tax_total),
    refunded_total: amountOf(full?.refunded_total),
    prices_include_tax: full?.prices_include_tax ?? null,
    payment_method: full?.payment_method ?? null,
    shipping_method: full?.shipping_method ?? null,
    customer_note: full?.customer_note ?? null,
    paid_at: full?.paid_at ?? null,
    completed_at: full?.completed_at ?? null,
    source_modified_at: full?.source_modified_at ?? null,
    // Checked here too: a source that skipped `fitLegacyDetail` is refused, never stored unbounded
    detail: full ? legacyOrderDetailSchema.parse(full.detail) : null,
  }
}

/** The row an old order is written as; `lines` keeps its short form (`{ lines }`). */
export function legacyRowOf(order: LegacyOrderInput) {
  const { full, ...short } = order
  return {
    ...short,
    total: Number(order.total),
    lines: { lines: order.lines },
    ...fullColumns(full ?? null),
  }
}
