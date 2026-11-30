import type { Kurus } from "../money"
import { DISCOUNT_RULE, discountView } from "./discount"
import type { PricePoint } from "./discount"

/**
 * How a variant's price is shown (F4.3, ADR-0023), for the storefront and
 * the page's structured data alike: what it costs now, and, only when it
 * is a discount the 30-day rule allows to show, the price struck through.
 */
export interface PriceDisplay {
  current: Kurus
  /** The price without any sale: Medusa's original amount. */
  regular: Kurus
  /** Shown struck through; null when the price is not shown as a discount. */
  before: Kurus | null
  /**
   * The rule's price before the discount, shown or not: for the shop, to
   * see why a discount is not struck through. Null without a discount.
   */
  lowest_before: Kurus | null
  on_sale: boolean
  /** When the discount began; null when there is none. */
  since: Date | null
  basis: "history" | "regular" | null
  rule_version: typeof DISCOUNT_RULE.version
}

const DAY_MS = 24 * 60 * 60 * 1000

interface Live {
  amount: Kurus
  original: Kurus
}

// The recorded prices and, when they trail it, the live one from now
const withLive = (history: readonly PricePoint[], live: Live, now: Date): PricePoint[] => {
  const last = history.at(-1)
  return last?.amount === live.amount && last.original === live.original
    ? [...history]
    : [...history, { at: now, amount: live.amount, original: live.original }]
}

/**
 * How far back the history must reach for `priceDisplay` to read it as
 * the whole history would (docs/24 §3 D2-2): the start of the rule's
 * window before today's discount began. A price that applied only before
 * it never counts. Null without a discount: nothing before now matters.
 */
export function historyNeededFrom(
  history: readonly PricePoint[],
  live: Live,
  now: Date
): Date | null {
  const view = discountView(withLive(history, live, now))
  return view?.discounted && view.since
    ? new Date(view.since.getTime() - DISCOUNT_RULE.windowDays * DAY_MS)
    : null
}

/**
 * The display from a variant's recorded prices (oldest first) and what it
 * sells at now. The history is written by events and an hourly check, so
 * it can trail a list that just began; the live price then counts as a
 * point of its own from now.
 *
 * A discount is shown only when the price before it is above the current
 * one: a price raised and then cut back within 30 days is no discount to
 * advertise, whatever the regular price says.
 */
export function priceDisplay(
  history: readonly PricePoint[],
  live: { amount: Kurus; original: Kurus },
  now: Date
): PriceDisplay {
  const view = discountView(withLive(history, live, now))
  const before = view?.before ?? null
  const onSale = Boolean(view?.discounted) && before !== null && before > live.amount
  return {
    current: live.amount,
    regular: live.original,
    before: onSale ? before : null,
    lowest_before: view?.discounted ? before : null,
    on_sale: onSale,
    since: onSale ? (view?.since ?? null) : null,
    basis: onSale ? (view?.basis ?? null) : null,
    rule_version: DISCOUNT_RULE.version,
  }
}
