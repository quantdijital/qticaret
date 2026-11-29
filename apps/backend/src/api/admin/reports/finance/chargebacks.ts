import { kurus, toMedusaAmount } from "../../../../lib/money"
import { REPORT_CURRENCY, byCurrency } from "../../../../lib/reports/currencies"
import { collections, vatBreakdown } from "../../../../lib/reports/finance"
import type { FinanceOrder } from "../../../../lib/reports/finance"

/** A dispute as the chargebacks module keeps it (only what the report reads). */
export interface ChargebackRecord {
  id: string
  order_id: string
  provider: string
  reason: string
  status: string
  /** In the order's currency, minor units. */
  amount: number
  created_at: Date | string
  due_at: Date | string | null
}

/** What the report needs of a dispute's order. */
export interface ChargebackOrder {
  display_id: number
  currency_code: string
}

export interface ChargebackRow {
  id: string
  order_display_id: number | null
  /** The order's currency (lower case): the amount is in it, never converted. */
  currency_code: string
  provider: string
  reason: string
  status: string
  amount: string
  opened_at: string
  due_at: string | null
}

/**
 * The report's parts in each currency but lira, by code (docs/24 D1-3): a
 * currency with disputes only (its orders from an earlier window) is listed too.
 */
export function otherCurrencyParts(
  orders: readonly (FinanceOrder & { currency_code: string })[],
  chargebacks: readonly ChargebackRow[]
) {
  const ordersIn = new Map(byCurrency(orders))
  const chargebacksIn = new Map(byCurrency(chargebacks))
  return [...new Set([...ordersIn.keys(), ...chargebacksIn.keys()])].sort().map((currency_code) => {
    const sold = ordersIn.get(currency_code) ?? []
    return {
      currency_code,
      orders: sold.length,
      vat: vatBreakdown(sold),
      payments: collections(sold),
      chargebacks: chargebacksIn.get(currency_code) ?? [],
    }
  })
}

/**
 * The report's dispute rows, each in its order's currency (security review
 * 2026-11-29). An order no longer found is taken to be in lira: every
 * dispute before the international market (docs/24 D1) was.
 */
export function chargebackRows(
  disputes: readonly ChargebackRecord[],
  orders: ReadonlyMap<string, ChargebackOrder>
): ChargebackRow[] {
  return disputes.map((dispute) => {
    const order = orders.get(dispute.order_id)
    return {
      id: dispute.id,
      order_display_id: order ? order.display_id : null,
      currency_code: (order?.currency_code ?? REPORT_CURRENCY).toLowerCase(),
      provider: dispute.provider,
      reason: dispute.reason,
      status: dispute.status,
      amount: toMedusaAmount(kurus(dispute.amount)),
      opened_at: new Date(dispute.created_at).toISOString(),
      due_at: dispute.due_at ? new Date(dispute.due_at).toISOString() : null,
    }
  })
}
