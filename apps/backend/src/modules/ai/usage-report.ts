/**
 * The usage report's arithmetic ("Yapay zekâ kullanımı", `GET
 * /admin/ai/usage/report`), apart from its queries so it can be tested
 * without a database: which Turkey days a period covers, and the rows the
 * database added up folded into totals, tasks, requesters and days. Only
 * calls and credits, and for the shop's own key its tokens: the service's
 * estimated cost is never part of it (on credits it is the platform's
 * margin data).
 */
import { turkeyDayOf, turkeyMonthBounds } from "./usage-summary"

const DAY_MS = 24 * 60 * 60 * 1000
const TURKEY_OFFSET_MS = 3 * 60 * 60 * 1000

export const AI_USAGE_PERIODS = ["this_month", "last_month", "last_7_days", "custom"] as const
export type AiUsagePeriod = (typeof AI_USAGE_PERIODS)[number]

/** How far back a range may reach: the month twelve months before this one. */
export const AI_USAGE_MONTHS_BACK = 12

export const DAY_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/

/** A range of Turkey days, both ends in; `start` and `end` the instants it spans. */
export interface AiUsageWindow {
  period: AiUsagePeriod
  from: string
  to: string
  start: Date
  end: Date
}

/** The instant a Turkey day (`YYYY-MM-DD`) starts. */
export const turkeyDayStart = (day: string): Date =>
  new Date(Date.parse(`${day}T00:00:00.000Z`) - TURKEY_OFFSET_MS)

const addDays = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00.000Z`) + days * DAY_MS).toISOString().slice(0, 10)

/** The earliest day a range may start on: the 1st of the month `AI_USAGE_MONTHS_BACK` ago. */
export function earliestUsageDay(now: Date): string {
  const today = turkeyDayOf(now)
  const year = Number(today.slice(0, 4))
  const month = Number(today.slice(5, 7)) - 1 - AI_USAGE_MONTHS_BACK
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10)
}

/** Why a custom range is refused; null when it is fine. */
export function customRangeProblem(from: string, to: string, now: Date): string | null {
  if (!DAY_PATTERN.test(from) || !DAY_PATTERN.test(to)) {
    return "ai.usage_range_invalid"
  }
  // A day that does not exist (2026-02-30) rolls over: refused
  if (addDays(from, 0) !== from || addDays(to, 0) !== to) {
    return "ai.usage_range_invalid"
  }
  if (from > to || to > turkeyDayOf(now)) {
    return "ai.usage_range_invalid"
  }
  if (from < earliestUsageDay(now)) {
    return "ai.usage_range_too_old"
  }
  return null
}

/**
 * The days of a period, Turkey's: this month to today, the whole last
 * month, today and the six days before it, or a custom range already
 * checked (`customRangeProblem`).
 */
export function usageWindowOf(
  period: AiUsagePeriod,
  now: Date,
  custom?: { from: string; to: string }
): AiUsageWindow {
  const today = turkeyDayOf(now)
  let from: string
  let to: string
  if (period === "custom" && custom) {
    from = custom.from
    to = custom.to
  } else if (period === "last_month") {
    const { from: start } = turkeyMonthBounds(today.slice(0, 7))
    const lastDay = turkeyDayOf(new Date(start.getTime() - 1))
    from = `${lastDay.slice(0, 7)}-01`
    to = lastDay
  } else if (period === "last_7_days") {
    from = addDays(today, -6)
    to = today
  } else {
    from = `${today.slice(0, 7)}-01`
    to = today
  }
  return {
    // "custom" without its days reads as this month, the days it took
    period: period === "custom" && !custom ? "this_month" : period,
    from,
    to,
    start: turkeyDayStart(from),
    end: turkeyDayStart(addDays(to, 1)),
  }
}

/** Every day of a window, in order. */
export function daysOf(window: Pick<AiUsageWindow, "from" | "to">): string[] {
  const days: string[] = []
  for (let day = window.from; day <= window.to; day = addDays(day, 1)) {
    days.push(day)
  }
  return days
}

type Numeric = number | string | null | undefined
const n = (value: Numeric): number => Number(value ?? 0) || 0

/** A row of the task query: one task, status and funding. */
export interface TaskRow {
  task: string
  status: string
  funding: string | null
  count: Numeric
  credits?: Numeric
  input_tokens?: Numeric
  output_tokens?: Numeric
  images?: Numeric
}

/** A row of the requester query: one requester (a user's id, the storefront's, or none) and funding. */
export interface RequesterRow {
  requested_by: string | null
  funding: string | null
  count: Numeric
  credits?: Numeric
}

/** A row of the day query: one Turkey day. */
export interface DayRow {
  day: string
  count: Numeric
  credits?: Numeric
}

export interface AiUsageTaskLine {
  id: string
  calls: number
  succeeded: number
  refused: number
  /** failed, timeout and cancelled. */
  failed: number
  credits: number
  /** Calls on the shop's own key, and what they counted. */
  own_key_calls: number
  input_tokens: number
  output_tokens: number
  images: number
}

export interface AiUsageRequesterLine {
  /** The user's id; null: a job or a member since gone; `storefront`: a shopper's search. */
  id: string | null
  calls: number
  credits: number
}

export interface AiUsageDayLine {
  day: string
  calls: number
  credits: number
}

export interface AiUsageFunding {
  calls: number
  credits: number
  input_tokens: number
  output_tokens: number
}

export interface AiUsageReportData {
  period: AiUsagePeriod
  from: string
  to: string
  totals: { calls: number; succeeded: number; refused: number; failed: number; credits: number }
  funding: { platform_credit: AiUsageFunding; own_key: AiUsageFunding }
  tasks: AiUsageTaskLine[]
  requesters: AiUsageRequesterLine[]
  days: AiUsageDayLine[]
}

const emptyTask = (id: string): AiUsageTaskLine => ({
  id,
  calls: 0,
  succeeded: 0,
  refused: 0,
  failed: 0,
  credits: 0,
  own_key_calls: 0,
  input_tokens: 0,
  output_tokens: 0,
  images: 0,
})

const emptyFunding = (): AiUsageFunding => ({
  calls: 0,
  credits: 0,
  input_tokens: 0,
  output_tokens: 0,
})

// Credits are the platform path's alone; a row before adr/0085 reads as the shop's own key
const onCredits = (funding: string | null): boolean => funding === "platform_credit"

const byCreditsThenCalls = <T extends { credits: number; calls: number }>(
  a: T,
  b: T,
  tie: number
): number => b.credits - a.credits || b.calls - a.calls || tie

/** The rows folded: totals, both funding paths, tasks and requesters the dearest first, every day. */
export function usageReportOf(
  window: Pick<AiUsageWindow, "period" | "from" | "to">,
  rows: { tasks: readonly TaskRow[]; requesters: readonly RequesterRow[]; days: readonly DayRow[] }
): AiUsageReportData {
  const totals = { calls: 0, succeeded: 0, refused: 0, failed: 0, credits: 0 }
  const funding = { platform_credit: emptyFunding(), own_key: emptyFunding() }
  const tasks = new Map<string, AiUsageTaskLine>()
  for (const row of rows.tasks) {
    const count = n(row.count)
    const credits = onCredits(row.funding) ? n(row.credits) : 0
    const line = tasks.get(row.task) ?? emptyTask(row.task)
    line.calls += count
    line.credits += credits
    if (row.status === "succeeded") {
      line.succeeded += count
      totals.succeeded += count
    } else if (row.status === "refused") {
      line.refused += count
      totals.refused += count
    } else {
      line.failed += count
      totals.failed += count
    }
    const path = onCredits(row.funding) ? funding.platform_credit : funding.own_key
    path.calls += count
    path.credits += credits
    if (!onCredits(row.funding)) {
      line.own_key_calls += count
      line.input_tokens += n(row.input_tokens)
      line.output_tokens += n(row.output_tokens)
      line.images += n(row.images)
      path.input_tokens += n(row.input_tokens)
      path.output_tokens += n(row.output_tokens)
    }
    totals.calls += count
    totals.credits += credits
    tasks.set(row.task, line)
  }
  const requesters = new Map<string | null, AiUsageRequesterLine>()
  for (const row of rows.requesters) {
    const line = requesters.get(row.requested_by) ?? { id: row.requested_by, calls: 0, credits: 0 }
    line.calls += n(row.count)
    line.credits += onCredits(row.funding) ? n(row.credits) : 0
    requesters.set(row.requested_by, line)
  }
  const counted = new Map(rows.days.map((row) => [row.day, row]))
  return {
    period: window.period,
    from: window.from,
    to: window.to,
    totals,
    funding,
    tasks: [...tasks.values()].sort((a, b) => byCreditsThenCalls(a, b, a.id.localeCompare(b.id))),
    requesters: [...requesters.values()].sort((a, b) =>
      byCreditsThenCalls(a, b, (a.id ?? "").localeCompare(b.id ?? ""))
    ),
    days: daysOf(window).map((day) => {
      const row = counted.get(day)
      return { day, calls: n(row?.count), credits: n(row?.credits) }
    }),
  }
}
