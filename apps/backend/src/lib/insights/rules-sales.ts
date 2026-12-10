import { changeOf, lira, ratio } from "./math"
import {
  BASKET_CHANGE,
  MIN_ORDERS_FOR_COUNT,
  MIN_PRODUCT_SALES,
  MIN_WEEK_ORDERS,
  MIN_WEEK_SALES,
  ORDERS_CHANGE,
  PRODUCT_DROP,
  PRODUCT_SURGE,
  SALES_CHANGE,
  WINDOW_DAYS,
} from "./thresholds"
import type { InsightInput, ProductWeeks, Ranked } from "./types"

/**
 * The sales rules: revenue, order count and average basket this week
 * against the last, and the product whose sales moved most. Each answers
 * one insight or none; a small shop's weeks are left alone (the floors in
 * thresholds.ts).
 */

/** An up-or-down insight: `<name>_up` is good news, `<name>_down` a warning. */
function moved(
  name: string,
  change: number,
  facts: Record<string, number>,
  downIsBad = true
): Ranked {
  const up = change > 0
  return {
    key: `${name}_${up ? "up" : "down"}`,
    severity: up ? "good" : downIsBad ? "warn" : "info",
    facts: { change: ratio(change), days: WINDOW_DAYS, ...facts },
    question_key: `${name}_${up ? "up" : "down"}`,
    weight: Math.abs(change),
  }
}

/** Revenue moved by SALES_CHANGE or more, from a week worth reading. */
export function salesRule(input: InsightInput): Ranked | null {
  const weeks = input.sales
  if (!weeks || weeks.previous.sales < MIN_WEEK_SALES || weeks.previous.orders < MIN_WEEK_ORDERS) {
    return null
  }
  const change = changeOf(weeks.current.sales, weeks.previous.sales)
  if (change === null || Math.abs(change) < SALES_CHANGE) {
    return null
  }
  return moved("sales", change, {
    current: lira(weeks.current.sales),
    previous: lira(weeks.previous.sales),
  })
}

/** The number of orders moved by ORDERS_CHANGE or more. */
export function ordersRule(input: InsightInput): Ranked | null {
  const weeks = input.sales
  if (!weeks || weeks.previous.orders < MIN_ORDERS_FOR_COUNT) {
    return null
  }
  const change = changeOf(weeks.current.orders, weeks.previous.orders)
  if (change === null || Math.abs(change) < ORDERS_CHANGE) {
    return null
  }
  return moved("orders", change, {
    current: weeks.current.orders,
    previous: weeks.previous.orders,
  })
}

/** The average basket moved by BASKET_CHANGE or more, both weeks with enough orders. */
export function basketRule(input: InsightInput): Ranked | null {
  const weeks = input.sales
  if (
    !weeks ||
    weeks.current.orders < MIN_ORDERS_FOR_COUNT ||
    weeks.previous.orders < MIN_ORDERS_FOR_COUNT
  ) {
    return null
  }
  const current = weeks.current.sales / weeks.current.orders
  const previous = weeks.previous.sales / weeks.previous.orders
  const change = changeOf(current, previous)
  if (change === null || Math.abs(change) < BASKET_CHANGE) {
    return null
  }
  // A smaller basket is worth knowing, not alarming: more small orders can be good news
  return moved("basket", change, { current: lira(current), previous: lira(previous) }, false)
}

const productFacts = (product: ProductWeeks, change: number) => ({
  product_id: product.product_id,
  title: product.title,
  change: ratio(change),
  current: lira(product.current),
  previous: lira(product.previous),
  days: WINDOW_DAYS,
})

/** Products that sold enough last week to read a change from, with their change. */
const readable = (products: readonly ProductWeeks[]) =>
  products.flatMap((product) => {
    const change =
      product.previous >= MIN_PRODUCT_SALES ? changeOf(product.current, product.previous) : null
    return change === null ? [] : [{ product, change }]
  })

/** The product whose sales grew most in lira, by PRODUCT_SURGE or more. */
export function productSurgeRule(input: InsightInput): Ranked | null {
  const best = readable(input.sales?.products ?? [])
    .filter(({ change }) => change >= PRODUCT_SURGE)
    .sort(
      (a, b) => b.product.current - b.product.previous - (a.product.current - a.product.previous)
    )[0]
  return best
    ? {
        key: "product_surge",
        severity: "good",
        facts: productFacts(best.product, best.change),
        question_key: "product_surge",
        weight: best.change,
      }
    : null
}

/** The product whose sales fell most in lira, by PRODUCT_DROP or more. */
export function productDropRule(input: InsightInput): Ranked | null {
  const worst = readable(input.sales?.products ?? [])
    .filter(({ change }) => change <= -PRODUCT_DROP)
    .sort(
      (a, b) => b.product.previous - b.product.current - (a.product.previous - a.product.current)
    )[0]
  return worst
    ? {
        key: "product_drop",
        severity: "warn",
        facts: productFacts(worst.product, worst.change),
        question_key: "product_drop",
        weight: Math.abs(worst.change),
      }
    : null
}
