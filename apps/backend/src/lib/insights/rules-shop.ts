import { lira, ratio, shareOf } from "./math"
import {
  COVER_DAYS,
  COVER_SALES_DAYS,
  IDLE_SHARE,
  MIN_BUYERS,
  MIN_COVER_UNITS,
  MIN_IDLE_VALUE,
  MIN_NORM_ORDERS,
  MIN_SHARE_ORDERS,
  MIN_WEEK_RETURNS,
  MIN_ZERO_SEARCHES,
  RETURN_NORM_WEEKS,
  RETURN_RISE,
  RETURN_RISE_POINTS,
  RETURNING_SHIFT,
  SHARE_SHIFT,
  TERM_LENGTH,
  WINDOW_DAYS,
  ZERO_TERMS_SHOWN,
} from "./thresholds"
import type { InsightInput, Ranked, ShareWeeks } from "./types"

/**
 * The rules beyond revenue: a best seller about to run out, idle stock,
 * returns above their own norm, searches that find nothing, a payment
 * method's or traffic source's share moving, and returning buyers' share
 * moving. Each answers one insight or none.
 */

/** The best seller whose stock lasts fewest days at its recent pace, under COVER_DAYS. */
export function stockCoverRule(input: InsightInput): Ranked | null {
  const shortest = (input.cover ?? [])
    .filter((variant) => variant.sold >= MIN_COVER_UNITS && variant.available > 0)
    .map((variant) => ({ variant, days: variant.available / (variant.sold / COVER_SALES_DAYS) }))
    .filter(({ days }) => days < COVER_DAYS)
    .sort((a, b) => a.days - b.days || b.variant.sold - a.variant.sold)[0]
  if (!shortest) {
    return null
  }
  const { variant, days } = shortest
  return {
    key: "stock_cover",
    severity: "warn",
    facts: {
      product_id: variant.product_id,
      title: variant.title,
      variant_title: variant.variant_title,
      available: variant.available,
      // Whole days, never "0 days" while something is on the shelf
      cover_days: Math.max(1, Math.floor(days)),
      per_day: Math.round((variant.sold / COVER_SALES_DAYS) * 10) / 10,
    },
    question_key: "stock_cover",
    weight: (COVER_DAYS - days) / COVER_DAYS,
  }
}

/** Stock unsold for the idle days, worth MIN_IDLE_VALUE and IDLE_SHARE of the stock's value. */
export function idleStockRule(input: InsightInput): Ranked | null {
  const idle = input.idle
  if (!idle || idle.idle_value < MIN_IDLE_VALUE) {
    return null
  }
  const share = shareOf(idle.idle_value, idle.value)
  if (share < IDLE_SHARE) {
    return null
  }
  return {
    key: "idle_stock",
    severity: "info",
    facts: {
      idle_value: lira(idle.idle_value),
      share: ratio(share),
      items: idle.idle_items,
      idle_days: idle.idle_days,
    },
    question_key: "idle_stock",
    weight: share,
  }
}

/** Return requests per order this week well above the weeks before. */
export function returnsRule(input: InsightInput): Ranked | null {
  const weeks = input.returns
  if (
    !weeks ||
    weeks.current.requests < MIN_WEEK_RETURNS ||
    weeks.current.orders === 0 ||
    weeks.norm.orders < MIN_NORM_ORDERS
  ) {
    return null
  }
  const rate = shareOf(weeks.current.requests, weeks.current.orders)
  const norm = shareOf(weeks.norm.requests, weeks.norm.orders)
  if (rate < norm * RETURN_RISE || rate - norm < RETURN_RISE_POINTS) {
    return null
  }
  return {
    key: "returns_up",
    severity: "warn",
    facts: {
      requests: weeks.current.requests,
      rate: ratio(rate),
      norm: ratio(norm),
      days: WINDOW_DAYS,
      weeks: RETURN_NORM_WEEKS,
    },
    question_key: "returns_up",
    weight: norm > 0 ? rate / norm - 1 : 1,
  }
}

/** Plain text, one line, cut to TERM_LENGTH: a shopper typed it. */
const termOf = (term: string): string => {
  const line = term.replace(/\s+/g, " ").trim()
  return line.length > TERM_LENGTH ? `${line.slice(0, TERM_LENGTH - 1)}…` : line
}

/** Searches that found nothing this week, with the terms most often behind them. */
export function zeroSearchRule(input: InsightInput): Ranked | null {
  const search = input.search
  if (!search || search.zero_results < MIN_ZERO_SEARCHES) {
    return null
  }
  const terms = search.terms
    .slice(0, ZERO_TERMS_SHOWN)
    .map((row) => termOf(row.term))
    .filter((term) => term !== "")
  if (terms.length === 0) {
    return null
  }
  const share = shareOf(search.zero_results, search.searches)
  return {
    key: "search_zero",
    severity: "info",
    facts: {
      zero_results: search.zero_results,
      share: ratio(share),
      terms,
      days: WINDOW_DAYS,
    },
    question_key: "search_zero",
    weight: share,
  }
}

const total = (counts: ReadonlyMap<string, number>) =>
  [...counts.values()].reduce((sum, count) => sum + count, 0)

/** The name whose share of orders moved most, by SHARE_SHIFT or more; `unknown` is no name. */
function shift(weeks: ShareWeeks | undefined) {
  if (!weeks) {
    return null
  }
  const now = total(weeks.current)
  const before = total(weeks.previous)
  if (now < MIN_SHARE_ORDERS || before < MIN_SHARE_ORDERS) {
    return null
  }
  const names = new Set([...weeks.current.keys(), ...weeks.previous.keys()])
  names.delete("unknown")
  const moves = [...names]
    .map((name) => {
      const share = shareOf(weeks.current.get(name) ?? 0, now)
      const previous = shareOf(weeks.previous.get(name) ?? 0, before)
      return { name, share, previous, points: share - previous }
    })
    .filter((row) => Math.abs(row.points) >= SHARE_SHIFT)
    .sort((a, b) => Math.abs(b.points) - Math.abs(a.points) || a.name.localeCompare(b.name))
  return moves[0] ?? null
}

function shareRule(key: string, weeks: ShareWeeks | undefined): Ranked | null {
  const moved = shift(weeks)
  return moved
    ? {
        key,
        severity: "info",
        facts: {
          name: moved.name,
          share: ratio(moved.share),
          previous: ratio(moved.previous),
          days: WINDOW_DAYS,
        },
        question_key: key,
        weight: Math.abs(moved.points),
      }
    : null
}

/** A payment method's share of the week's orders moved by SHARE_SHIFT. */
export const paymentShiftRule = (input: InsightInput) => shareRule("payment_shift", input.payments)

/** A traffic source's share of the week's orders moved by SHARE_SHIFT. */
export const sourceShiftRule = (input: InsightInput) => shareRule("source_shift", input.sources)

/** Returning buyers' share of the week's buyers moved by RETURNING_SHIFT (counts only). */
export function returningShiftRule(input: InsightInput): Ranked | null {
  const weeks = input.buyers
  if (!weeks || weeks.current.buyers < MIN_BUYERS || weeks.previous.buyers < MIN_BUYERS) {
    return null
  }
  const share = shareOf(weeks.current.returning, weeks.current.buyers)
  const previous = shareOf(weeks.previous.returning, weeks.previous.buyers)
  if (Math.abs(share - previous) < RETURNING_SHIFT) {
    return null
  }
  return {
    key: share > previous ? "returning_up" : "new_buyers_up",
    severity: "info",
    facts: {
      share: ratio(share),
      previous: ratio(previous),
      buyers: weeks.current.buyers,
      days: WINDOW_DAYS,
    },
    question_key: "buyers_shift",
    weight: Math.abs(share - previous),
  }
}
