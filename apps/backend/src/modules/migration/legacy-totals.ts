import {
  LEGACY_NOT_SALES,
  LEGACY_NOT_SALE_WORDS,
  TOTALS_CURRENCY,
} from "../../lib/customers/totals"
import type { LegacyTotals } from "../../lib/customers/totals"
import type { Executor } from "./legacy-orders"

// Customers asked in one statement at most
const CHUNK = 200

const marks = (count: number) => Array.from({ length: count }, () => "?").join(", ")

/**
 * Each customer's old orders that were sales (adr/0042 §4), added up in
 * one grouped statement per batch: in the shop's currency only, never an
 * erased (KVKK) or deleted row, never one that was no sale
 * (`LEGACY_NOT_SALES`, or for a short-form row its status word); a partly
 * refunded one at its total less the refund. A customer without any is
 * left out.
 */
export async function legacyTotalsOf(
  manager: Executor,
  customerIds: readonly string[]
): Promise<Map<string, LegacyTotals>> {
  const found = new Map<string, LegacyTotals>()
  const ids = [...new Set(customerIds)]
  for (let start = 0; start < ids.length; start += CHUNK) {
    const chunk = ids.slice(start, start + CHUNK)
    const rows = (await manager.execute(
      `SELECT customer_id, count(*)::int AS orders,
              sum(GREATEST(total - COALESCE(refunded_total, 0), 0))::text AS spent,
              max(placed_at) AS last_at
       FROM legacy_order
       WHERE customer_id IN (${marks(chunk.length)})
         AND deleted_at IS NULL AND erased_at IS NULL
         AND (email IS NULL OR email NOT LIKE 'anonim-%@kvkk.invalid')
         AND lower(currency_code) = ?
         AND (CASE WHEN status_code IS NULL
               THEN status NOT IN (${marks(LEGACY_NOT_SALE_WORDS.length)})
               ELSE status_code NOT IN (${marks(LEGACY_NOT_SALES.length)}) END)
       GROUP BY customer_id`,
      [...chunk, TOTALS_CURRENCY, ...LEGACY_NOT_SALE_WORDS, ...LEGACY_NOT_SALES]
    )) as {
      customer_id: string
      // `::int` reads as a number; a driver set to read integers as text gives a string
      orders: number | string
      spent: string | null
      last_at: Date | null
    }[]
    for (const row of rows) {
      found.set(row.customer_id, {
        orders: Number(row.orders),
        spent: row.spent ?? "0",
        last_at: row.last_at,
      })
    }
  }
  return found
}
