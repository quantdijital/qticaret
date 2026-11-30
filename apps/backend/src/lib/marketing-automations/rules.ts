import { DISCOUNT_RULE } from "../pricing/discount"

/**
 * The rules the ready-made marketing automations share (docs/27 M4).
 * Pure: the job reads the facts, these decide. What a customer gets is
 * kept small on purpose: one automation e-mail a day at most, none at
 * night, each reason once.
 */

const HOUR_MS = 60 * 60 * 1000
export const DAY_MS = 24 * HOUR_MS

/** One automation e-mail a recipient in this long, whichever automation sends it. */
export const RECIPIENT_GAP_MS = DAY_MS

/** Automation e-mails go from this hour (Türkiye) ... */
export const SEND_FROM_HOUR = 9
/** ... until this one; outside, the run waits for the morning. */
export const SEND_UNTIL_HOUR = 21
// Türkiye keeps UTC+3 all year (no summer time since 2016)
const TR_OFFSET_MS = 3 * HOUR_MS

/** Whether automation e-mails may go now: not at night, in Türkiye's time. */
export function withinSendingHours(now: Date): boolean {
  const hour = new Date(now.getTime() + TR_OFFSET_MS).getUTCHours()
  return hour >= SEND_FROM_HOUR && hour < SEND_UNTIL_HOUR
}

/**
 * How far back each automation looks for a reason past its delay. A
 * reason older than this is let go: turning an automation on does not
 * write to everyone who ever subscribed or ordered.
 */
export const LOOKBACK_MS = {
  welcome: 3 * DAY_MS,
  review_request: 7 * DAY_MS,
  price_drop: 3 * DAY_MS,
} as const

/** A window `[from, until)` for reasons that are `delayMs` old, within the lookback. */
export function dueWindow(now: Date, delayMs: number, lookbackMs: number) {
  const until = new Date(now.getTime() - delayMs)
  return { from: new Date(until.getTime() - lookbackMs), until }
}

/** A win-back is due for a last order older than `days`, but not one gone for half a year more. */
export const WINBACK_SPAN_MS = 180 * DAY_MS

export function winbackWindow(now: Date, days: number) {
  const until = new Date(now.getTime() - days * DAY_MS)
  return { from: new Date(until.getTime() - WINBACK_SPAN_MS), until }
}

/** A price from a moment on, in kuruş (`price_record`, oldest first). */
export interface PriceStep {
  id: string
  at: Date
  amount: number
}

export interface PriceDrop {
  /** The price the message names as before: the lowest a shopper could have paid lately. */
  before: number
  now: number
  percent: number
  /** The price row the drop is: a later drop is a new reason, this one is told once. */
  step_id: string
}

/** The price in force at a moment: the last step that began by then; none before the first. */
function inForceAt(steps: readonly PriceStep[], at: Date): PriceStep | null {
  let found: PriceStep | null = null
  for (const step of steps) {
    if (step.at.getTime() <= at.getTime()) {
      found = step
    }
  }
  return found
}

/**
 * Whether a wishlisted variant's price came down enough to tell its
 * customer (docs/27 M4), and from what. The price the e-mail names as
 * before is the lower of the price when the line was added and the
 * lowest price in force in the price-label rule's window before the new
 * price began (`DISCOUNT_RULE`, Fiyat Etiketi Yönetmeliği md. 11/1): a
 * price raised for a day and lowered again is no drop, and the e-mail
 * never shows a higher "before" than the shop's own discount label may.
 * Null when the current price began before the line was added, or the
 * drop is less than `percent`.
 */
export function priceDropOf(
  steps: readonly PriceStep[],
  addedAt: Date,
  percent: number
): PriceDrop | null {
  const current = steps.at(-1)
  const seen = inForceAt(steps, addedAt) ?? steps[0]
  if (!current || !seen || current.at.getTime() <= addedAt.getTime() || current === seen) {
    return null
  }
  const windowStart = current.at.getTime() - DISCOUNT_RULE.windowDays * DAY_MS
  const earlier = steps.slice(0, -1)
  const window = earlier.filter((step, index) => {
    const until = earlier[index + 1]?.at ?? current.at
    return until.getTime() > windowStart
  })
  const before = Math.min(seen.amount, ...window.map((step) => step.amount))
  if (before <= 0 || current.amount >= before) {
    return null
  }
  const drop = ((before - current.amount) / before) * 100
  // A hair under the threshold from floating point counts as reaching it
  if (drop + 1e-9 < percent) {
    return null
  }
  return { before, now: current.amount, percent: Math.floor(drop), step_id: current.id }
}

/** The best drop among a line's variants (a product kept as a whole), or null. */
export function bestDrop(drops: readonly (PriceDrop | null)[]): PriceDrop | null {
  let best: PriceDrop | null = null
  for (const drop of drops) {
    if (drop && (!best || drop.percent > best.percent)) {
      best = drop
    }
  }
  return best
}
