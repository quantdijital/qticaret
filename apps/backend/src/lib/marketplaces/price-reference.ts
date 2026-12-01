/**
 * The struck-through price on a channel (entegrator-ozellikleri.md §7.1;
 * Ticari Reklam ve Haksız Ticari Uygulamalar Yönetmeliği md. 14, RG
 * 01.07.2026): the price "before the discount" may be at most the lowest
 * price of the last ten days on that same channel, never our site's price
 * or another channel's. The channel's own history (`marketplace_price_
 * history`) holds one row a listing and day: the day's lowest sent price,
 * its last, and the price in force before its first send (`prev_price`,
 * so a price unchanged for weeks still counts on every day of the window).
 * Pure; days are Turkey's (UTC+3, no daylight saving since 2016).
 */

export const REFERENCE_DAYS = 10
/** The rule applies to what is shown from this day on. */
export const REFERENCE_RULE_FROM = "2026-07-01"
/** History rows older than this many days are dropped. */
export const HISTORY_KEEP_DAYS = 40

const DAY_MS = 24 * 60 * 60 * 1000
const TURKEY_OFFSET_MS = 3 * 60 * 60 * 1000

/** `YYYY-MM-DD` in Turkey. */
export const turkeyDay = (at: Date): string =>
  new Date(at.getTime() + TURKEY_OFFSET_MS).toISOString().slice(0, 10)

/** The day `days` before `day` (`YYYY-MM-DD`). */
export const dayBefore = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) - days * DAY_MS).toISOString().slice(0, 10)

export interface PriceHistoryDay {
  day: string
  /** Kuruş, the day's lowest sale price sent. */
  min_price: number
  /** Kuruş, the day's last sale price sent. */
  last_price: number
  /** Kuruş, the price in force before the day's first send; null before any send. */
  prev_price: number | null
}

/**
 * The lowest price in force on the channel over the ten days before
 * today; null when nothing was ever sent (no discount may be shown then).
 * `lastSent` stands for every day when nothing was sent in the window.
 * Today counts too (review O4): what stood before its first send, and its
 * lowest send unless that is the very sale price going now (the discount
 * itself is no earlier price; a lower one sent earlier today is).
 */
export function referencePrice(
  rows: readonly PriceHistoryDay[],
  today: string,
  lastSent: number | null,
  sale: number | null = null
): number | null {
  const from = dayBefore(today, REFERENCE_DAYS)
  const prices: number[] = []
  for (const row of rows) {
    if (row.day === today) {
      if (row.prev_price !== null) {
        prices.push(row.prev_price)
      }
      if (row.min_price !== sale) {
        prices.push(row.min_price)
      }
    } else if (row.day >= from && row.day < today) {
      prices.push(row.min_price)
      if (row.prev_price !== null) {
        prices.push(row.prev_price)
      }
    }
  }
  if (prices.length === 0) {
    return lastSent
  }
  return Math.min(...prices)
}

/**
 * The list price sent beside the sale price: the struck-through price we
 * would show (our own price through the rule), capped by the reference.
 * `capped` when the cap took part of the discount away (shown as an issue:
 * a price raised before a discount reads as a violation).
 */
export function listPriceOf(input: {
  sale: number
  desiredList: number
  reference: number | null
  today: string
}): { list: number; capped: boolean } {
  const desired = Math.max(input.sale, input.desiredList)
  if (input.today < REFERENCE_RULE_FROM) {
    return { list: desired, capped: false }
  }
  const list =
    input.reference === null ? input.sale : Math.max(input.sale, Math.min(desired, input.reference))
  return { list, capped: desired > list }
}

/** Today's row after one more send of `price`; `lastSent` is the price in force before it. */
export function historyAfterSend(
  today: PriceHistoryDay | undefined,
  day: string,
  price: number,
  lastSent: number | null
): PriceHistoryDay {
  if (!today) {
    return { day, min_price: price, last_price: price, prev_price: lastSent }
  }
  return { ...today, min_price: Math.min(today.min_price, price), last_price: price }
}
