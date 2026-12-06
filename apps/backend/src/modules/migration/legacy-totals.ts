import {
  LEGACY_SALES,
  LEGACY_SALE_WORDS,
  TOTALS_CURRENCY,
  legacyWordKey,
  legacyWordSql,
} from "../../lib/customers/totals"
import type { LegacyTotals } from "../../lib/customers/totals"
import type { Executor } from "./legacy-orders"

// The short form's sale words as the SQL compares them (`legacyWordSql`)
const SALE_WORDS = LEGACY_SALE_WORDS.map(legacyWordKey)

// Customers asked in one statement at most
const CHUNK = 200

const marks = (count: number) => Array.from({ length: count }, () => "?").join(", ")

interface TotalsRow {
  customer_id: string
  // `::int` reads as a number; a driver set to read integers as text gives a string
  orders: number | string
  spent: string | null
  last_at: Date | null
}

/** One grouped statement over the customers `who` picks (its SQL and values). */
async function totalsWhere(
  manager: Executor,
  who: string,
  values: readonly unknown[],
  found: Map<string, LegacyTotals>
): Promise<void> {
  const rows = (await manager.execute(
    `SELECT customer_id, count(*)::int AS orders,
            sum(GREATEST(total - COALESCE(refunded_total, 0), 0))::text AS spent,
            max(placed_at) AS last_at
     FROM legacy_order
     WHERE ${who}
       AND deleted_at IS NULL AND erased_at IS NULL
       AND (email IS NULL OR email NOT LIKE 'anonim-%@kvkk.invalid')
       AND lower(currency_code) = ?
       AND (CASE WHEN status_code IS NULL
             THEN ${legacyWordSql("status")} IN (${marks(SALE_WORDS.length)})
             ELSE status_code IN (${marks(LEGACY_SALES.length)}) END)
     GROUP BY customer_id`,
    [...values, TOTALS_CURRENCY, ...SALE_WORDS, ...LEGACY_SALES]
  )) as TotalsRow[]
  for (const row of rows) {
    found.set(row.customer_id, {
      orders: Number(row.orders),
      spent: row.spent ?? "0",
      last_at: row.last_at,
    })
  }
}

/**
 * Each customer's old orders that were sales (adr/0042 §4), added up in
 * grouped statements: in the shop's currency only, never an erased (KVKK)
 * or deleted row, only one that was a sale (allowlists: `LEGACY_SALES`,
 * or for a short-form row its status word, `LEGACY_SALE_WORDS`, without
 * case); a partly refunded one at its total less the refund. `customerIds` null: every customer's, in one statement (the
 * segments' read). A customer without any is left out.
 */
export async function legacyTotalsOf(
  manager: Executor,
  customerIds: readonly string[] | null
): Promise<Map<string, LegacyTotals>> {
  const found = new Map<string, LegacyTotals>()
  if (customerIds === null) {
    await totalsWhere(manager, "customer_id IS NOT NULL", [], found)
    return found
  }
  const ids = [...new Set(customerIds)]
  for (let start = 0; start < ids.length; start += CHUNK) {
    const chunk = ids.slice(start, start + CHUNK)
    await totalsWhere(manager, `customer_id IN (${marks(chunk.length)})`, chunk, found)
  }
  return found
}
