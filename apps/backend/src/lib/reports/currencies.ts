import { ZERO_KURUS, addKurus, fromMedusaAmount, toMedusaAmount } from "../money"
import type { Kurus, MedusaAmount } from "../money"

/**
 * Reports by currency (docs/24 §3 D1-3). The reports' numbers are lira
 * (the Turkish market's; adr/0007): a lira total never adds dollars in.
 * An international order (`/en`, USD or EUR) is counted beside them, in
 * its own currency, never converted: the rate is the order's own
 * (`metadata.qt_exchange_rate`) and the accountant's to apply.
 */

export const REPORT_CURRENCY = "try"

export interface CurrencyOrder {
  status: string
  currency_code: string
  total?: MedusaAmount | null
}

export interface CurrencyTotal {
  currency_code: string
  orders: number
  /** What they came to, a Medusa amount string ("1250.00"). */
  sales: string
}

/** The orders the reports count in lira, and the rest by currency. */
export function splitByCurrency<T extends { currency_code: string }>(
  orders: readonly T[]
): { lira: T[]; other: T[] } {
  const lira: T[] = []
  const other: T[] = []
  for (const order of orders) {
    ;(order.currency_code.toLowerCase() === REPORT_CURRENCY ? lira : other).push(order)
  }
  return { lira, other }
}

/** Orders grouped by their currency (lower case), by code. */
export function byCurrency<T extends { currency_code: string }>(
  orders: readonly T[]
): [string, T[]][] {
  const groups = new Map<string, T[]>()
  for (const order of orders) {
    const currency = order.currency_code.toLowerCase()
    groups.set(currency, [...(groups.get(currency) ?? []), order])
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))
}

/** Orders in other currencies, canceled ones left out: count and total per currency, by code. */
export function otherCurrencyTotals(orders: readonly CurrencyOrder[]): CurrencyTotal[] {
  const totals = new Map<string, { orders: number; sales: Kurus }>()
  for (const order of orders) {
    const currency = order.currency_code.toLowerCase()
    if (currency === REPORT_CURRENCY || order.status === "canceled") {
      continue
    }
    const sum = totals.get(currency) ?? { orders: 0, sales: ZERO_KURUS }
    totals.set(currency, {
      orders: sum.orders + 1,
      sales: addKurus(sum.sales, fromMedusaAmount(order.total ?? 0, { allowRounding: true })),
    })
  }
  return [...totals.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency_code, sum]) => ({
      currency_code,
      orders: sum.orders,
      sales: toMedusaAmount(sum.sales),
    }))
}
