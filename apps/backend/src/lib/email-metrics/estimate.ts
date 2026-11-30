import { MARK_SLOTS } from "./token"

/**
 * Counts to rates (docs/27 M5). Distinct opens and clicks are estimated,
 * not known: each message marks one of `MARK_SLOTS` slots by a hash of its
 * random nonce, and the share of slots marked gives the number of
 * messages behind them (linear counting). Nothing ties a slot to a
 * person. Mail privacy features (Apple's) open every pixel and link
 * scanners follow links, so opens and clicks are an estimate either way.
 */

/** One counter's row: one campaign, or one automation's month. */
export interface MetricCounts {
  sent: number
  opens: number
  clicks: number
  open_marks: number
  click_marks: number
}

export const NO_METRIC: Readonly<MetricCounts> = Object.freeze({
  sent: 0,
  opens: 0,
  clicks: 0,
  open_marks: 0,
  click_marks: 0,
})

/** How many messages marked `marks` of `slots` slots (linear counting); past full, the marks. */
export function distinctEstimate(marks: number, slots = MARK_SLOTS): number {
  if (!Number.isFinite(marks) || marks <= 0) {
    return 0
  }
  if (marks >= slots) {
    return Math.round(marks)
  }
  return Math.round(-slots * Math.log(1 - marks / slots))
}

/** A share, 0–1, rounded to four places; null when there is nothing to divide by. */
export function rateOf(part: number, whole: number): number | null {
  if (!(whole > 0)) {
    return null
  }
  return Math.round(Math.min(1, Math.max(0, part / whole)) * 10_000) / 10_000
}

/** What the panel shows for one campaign or one automation. */
export interface Engagement {
  /** Measured messages sent (a message went out with the pixel and the redirect). */
  sent: number
  /** Sent less the hard bounces known for them; null where bounces are not known (automations). */
  delivered: number | null
  /** Distinct messages opened, estimated. */
  opened: number
  /** Distinct messages with a click, estimated. */
  clicked: number
  /** Every open and click, repeats too. */
  opens: number
  clicks: number
  open_rate: number | null
  click_rate: number | null
  /** Clicks among the opened. */
  click_to_open: number | null
}

/**
 * The rates from counters. Each counter is estimated on its own and the
 * estimates summed (a message belongs to one counter: its campaign, or
 * its automation's month), never above what was sent or delivered.
 */
export function engagementOf(rows: readonly MetricCounts[], bounces: number | null): Engagement {
  let sent = 0
  let opens = 0
  let clicks = 0
  let opened = 0
  let clicked = 0
  for (const row of rows) {
    sent += row.sent
    opens += row.opens
    clicks += row.clicks
    opened += Math.min(row.sent, distinctEstimate(row.open_marks))
    clicked += Math.min(row.sent, distinctEstimate(row.click_marks))
  }
  const delivered = bounces === null ? null : Math.max(0, sent - Math.max(0, bounces))
  const base = delivered ?? sent
  opened = Math.min(opened, base)
  clicked = Math.min(clicked, base)
  return {
    sent,
    delivered,
    opened,
    clicked,
    opens,
    clicks,
    open_rate: rateOf(opened, base),
    click_rate: rateOf(clicked, base),
    click_to_open: rateOf(clicked, opened),
  }
}

/** The counter of a message: its campaign's, else its template's in the month it went (UTC). */
export function metricKeyOf(template: string, key: string | undefined, now: Date): string {
  if (template === "marketing.campaign" && key && /^camp_[A-Za-z0-9]{1,60}$/.test(key)) {
    return `campaign:${key}`
  }
  return `template:${template}:${now.toISOString().slice(0, 7)}`
}

/** The months (`YYYY-MM`, UTC) an automation's report covers: this one and the `count - 1` before. */
export function recentMonths(now: Date, count: number): string[] {
  const months: string[] = []
  for (let back = 0; back < count; back += 1) {
    const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1))
    months.push(day.toISOString().slice(0, 7))
  }
  return months
}
