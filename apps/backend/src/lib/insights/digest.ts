import { fromMedusaAmount } from "../money"
import type { MedusaAmount } from "../money"
import { methodOf } from "../reports/finance"
import { REPORT_CURRENCY } from "../reports/currencies"
import type { ProductWeeks, WeekSales } from "./types"

/**
 * Two weeks of orders read once, summed for the rules (pure): revenue and
 * orders per week, each product's sales per week, units per variant over
 * both weeks, payment methods per week, the carts and buyers of each week.
 * Revenue is lira and canceled orders are no sales, as on the dashboard;
 * buyers are kept as ids, only to be counted.
 */

type Rows<T> = (T | null)[] | null | undefined

export interface DigestOrder {
  id: string
  created_at: string | Date
  status: string
  currency_code: string
  total?: MedusaAmount | null
  customer_id?: string | null
  cart?: { id: string } | null
  items?: Rows<{
    product_id?: string | null
    product_title?: string | null
    variant_id?: string | null
    quantity?: number | string | null
    total?: MedusaAmount | null
  }>
  payment_collections?: Rows<{ payments?: Rows<{ provider_id?: string | null }> }>
}

export interface OrderDigest {
  current: WeekSales
  previous: WeekSales
  products: ProductWeeks[]
  /** Units sold over both weeks, by variant, with its product. */
  variants: Map<string, { units: number; product_id: string; title: string }>
  payments: { current: Map<string, number>; previous: Map<string, number> }
  carts: { current: string[]; previous: string[] }
  buyers: { current: string[]; previous: string[] }
  /** Every order of the last week, canceled and other currencies too (the return rate's base). */
  week_orders: number
}

const present = <T>(rows: Rows<T>): T[] => (rows ?? []).filter((row): row is T => row !== null)

/** Lira from an amount Medusa answered, to the kuruş. */
const amount = (value: MedusaAmount | null | undefined): number =>
  value === null || value === undefined ? 0 : fromMedusaAmount(value, { allowRounding: true }) / 100

const units = (value: number | string | null | undefined): number => {
  const number = Number(value ?? 0)
  return Number.isFinite(number) ? number : 0
}

const bump = (counts: Map<string, number>, key: string, by = 1) => {
  counts.set(key, (counts.get(key) ?? 0) + by)
}

/** The digest of orders created from `previousFrom`; those from `from` on are this week's. */
export function digestOrders(orders: readonly DigestOrder[], from: Date): OrderDigest {
  const digest: OrderDigest = {
    current: { sales: 0, orders: 0 },
    previous: { sales: 0, orders: 0 },
    products: [],
    variants: new Map(),
    payments: { current: new Map(), previous: new Map() },
    carts: { current: [], previous: [] },
    buyers: { current: [], previous: [] },
    week_orders: 0,
  }
  const products = new Map<string, ProductWeeks>()
  const buyers = { current: new Set<string>(), previous: new Set<string>() }
  for (const order of orders) {
    const week = new Date(order.created_at).getTime() >= from.getTime() ? "current" : "previous"
    if (week === "current") {
      digest.week_orders += 1
    }
    if (order.status === "canceled" || order.currency_code.toLowerCase() !== REPORT_CURRENCY) {
      continue
    }
    digest[week].sales += amount(order.total)
    digest[week].orders += 1
    if (order.cart) {
      digest.carts[week].push(order.cart.id)
    }
    if (order.customer_id) {
      buyers[week].add(order.customer_id)
    }
    const methods = new Set(
      present(order.payment_collections).flatMap((collection) =>
        present(collection.payments).map((payment) => methodOf(payment.provider_id))
      )
    )
    for (const method of methods) {
      bump(digest.payments[week], method)
    }
    for (const item of present(order.items)) {
      if (!item.product_id) {
        continue
      }
      const product = products.get(item.product_id) ?? {
        product_id: item.product_id,
        title: item.product_title ?? "",
        current: 0,
        previous: 0,
      }
      product[week] += amount(item.total)
      products.set(item.product_id, product)
      if (item.variant_id) {
        const variant = digest.variants.get(item.variant_id) ?? {
          units: 0,
          product_id: item.product_id,
          title: item.product_title ?? "",
        }
        variant.units += units(item.quantity)
        digest.variants.set(item.variant_id, variant)
      }
    }
  }
  digest.products = [...products.values()]
  digest.buyers = { current: [...buyers.current], previous: [...buyers.previous] }
  return digest
}

/** Orders per traffic source, by week, from the carts' sources; a cart without one is `unknown`. */
export function sourceWeeks(
  carts: OrderDigest["carts"],
  sources: ReadonlyMap<string, string>
): { current: Map<string, number>; previous: Map<string, number> } {
  const count = (ids: readonly string[]) => {
    const counts = new Map<string, number>()
    for (const id of ids) {
      bump(counts, sources.get(id) ?? "unknown")
    }
    return counts
  }
  return { current: count(carts.current), previous: count(carts.previous) }
}

/** The variants that sold most units, at most `limit`. */
export const topVariants = (variants: OrderDigest["variants"], limit: number) =>
  [...variants.entries()]
    .sort(([, a], [, b]) => b.units - a.units)
    .slice(0, limit)
    .map(([variant_id, entry]) => ({ variant_id, ...entry }))
