import { ZERO_KURUS, addKurus, fromMedusaAmount, kurus, toMedusaAmount } from "../money"
import type { Kurus, MedusaAmount } from "../money"

/**
 * A customer's numbers on the panel (customers list, their page, the
 * order's "Müşteri geçmişi"): how many orders, what they came to, the
 * average basket, the last order and the city it went to. Counted the
 * way the sales report counts sales, so the two never disagree: orders
 * that are not drafts, archived or canceled, at their total, in lira.
 * The customer's orders on the shop's old platform (`legacy_order`,
 * adr/0042 §4) count too, the sales among them (`LEGACY_NOT_SALES`).
 * Pure: the reader gathers the rows.
 */

/** The shop sells in lira (adr/0007); other currencies wait for F19, as in the reports. */
export const TOTALS_CURRENCY = "try"

/** Not sales, as the reports read them (dashboard/orders.ts NOT_ORDERS + canceled). */
export const NOT_SALES = ["draft", "archived", "canceled"] as const

/**
 * An old order that was no sale (`status_code`): never paid, cancelled,
 * failed or refunded whole. A partly refunded one counts, less the refund.
 */
export const LEGACY_NOT_SALES = ["pending_payment", "cancelled", "refunded", "failed"] as const

/**
 * The same for an order kept in the short form only (Shopify, a file; no
 * `status_code`): the status words the sources write for those states.
 */
export const LEGACY_NOT_SALE_WORDS = [
  "Ödeme bekleniyor",
  "İptal edildi",
  "İade edildi",
  "Başarısız",
  "Süresi doldu",
] as const

/** One customer's old orders that were sales, in `TOTALS_CURRENCY`, added up by the archive. */
export interface LegacyTotals {
  orders: number
  /** Their totals less refunds, lira as decimal text ("1250.5"). */
  spent: MedusaAmount
  last_at: string | Date | null
}

export interface TotalsOrder {
  customer_id?: string | null
  status?: string | null
  currency_code?: string | null
  total?: MedusaAmount | null
  created_at: string | Date
  shipping_address?: { city?: string | null; province?: string | null } | null
}

export interface CustomerTotals {
  customer_id: string
  orders: number
  /** What the orders came to, a Medusa amount string ("1250.00"). */
  spent: string
  /** `spent / orders`, kuruş rounded; "0.00" without orders. */
  average: string
  last_order_at: string | null
  /** The last order's city (il), else the customer's own address's; null when none told. */
  city: string | null
  /** How many of `orders` were placed on the old platform (already in `orders`). */
  legacy_orders: number
}

interface Tally {
  orders: number
  spent: Kurus
  lastAt: Date | null
  city: string | null
}

const kurusOf = (value: MedusaAmount | null | undefined): Kurus =>
  value === null || value === undefined
    ? ZERO_KURUS
    : fromMedusaAmount(value, { allowRounding: true })

// Turkish addresses keep the il in `province`, the ilçe in `city` (F1.4)
const cityOf = (address: TotalsOrder["shipping_address"]): string | null => {
  const text = (address?.province ?? address?.city ?? "").trim()
  return text === "" ? null : text
}

const isSale = (order: TotalsOrder): boolean =>
  !NOT_SALES.includes((order.status ?? "") as (typeof NOT_SALES)[number]) &&
  (order.currency_code ?? TOTALS_CURRENCY).toLowerCase() === TOTALS_CURRENCY

/**
 * Each asked customer's totals, in the order asked; a customer without
 * orders reads zeros (and their own address's city, when given). Their
 * old orders (`legacy`) add to the count, the spend and the last order;
 * the city stays this shop's (an old order's address is not read here).
 */
export function customerTotals(
  customerIds: readonly string[],
  orders: readonly TotalsOrder[],
  ownCities: ReadonlyMap<string, string | null> = new Map(),
  legacy: ReadonlyMap<string, LegacyTotals> = new Map()
): CustomerTotals[] {
  const tallies = new Map<string, Tally>(
    customerIds.map((id) => [id, { orders: 0, spent: ZERO_KURUS, lastAt: null, city: null }])
  )
  for (const order of orders) {
    const tally = order.customer_id ? tallies.get(order.customer_id) : undefined
    if (!tally || !isSale(order)) {
      continue
    }
    tally.orders += 1
    tally.spent = addKurus(tally.spent, kurusOf(order.total))
    const at = new Date(order.created_at)
    if (!tally.lastAt || at > tally.lastAt) {
      tally.lastAt = at
      tally.city = cityOf(order.shipping_address) ?? tally.city
    } else {
      tally.city ??= cityOf(order.shipping_address)
    }
  }
  return customerIds.map((id) => {
    const tally = tallies.get(id) ?? { orders: 0, spent: ZERO_KURUS, lastAt: null, city: null }
    const old = legacy.get(id)
    const legacyOrders = old && old.orders > 0 ? old.orders : 0
    if (old && legacyOrders > 0) {
      tally.orders += legacyOrders
      tally.spent = addKurus(tally.spent, kurusOf(old.spent))
      const at = old.last_at === null ? null : new Date(old.last_at)
      if (at && !Number.isNaN(at.getTime()) && (!tally.lastAt || at > tally.lastAt)) {
        tally.lastAt = at
      }
    }
    const average = tally.orders === 0 ? ZERO_KURUS : kurus(Math.round(tally.spent / tally.orders))
    return {
      customer_id: id,
      orders: tally.orders,
      spent: toMedusaAmount(tally.spent),
      average: toMedusaAmount(average),
      last_order_at: tally.lastAt?.toISOString() ?? null,
      city: tally.city ?? ownCities.get(id) ?? null,
      legacy_orders: legacyOrders,
    }
  })
}
