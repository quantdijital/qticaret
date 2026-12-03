import { startOfTurkishDay, turkishDay, turkishDayStart } from "../../dashboard/period"

/**
 * The summary e-mail's periods (Özet e-postası): yesterday against the
 * same weekday a week before, or the seven days before the weekly day
 * against the seven before them. Days are Turkey's (UTC+3 all year,
 * lib/dashboard/period.ts). A period is due from its hour for LATE_HOURS:
 * a worker down at eight still sends at ten, never the next evening.
 */

export type SummaryKind = "daily" | "weekly"
export type SummaryMode = "off" | "daily" | "weekly" | "both"

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS
const TURKEY_OFFSET_MS = 3 * HOUR_MS

/** How long after its hour a period still goes. */
export const LATE_HOURS = 4

export interface SummaryPeriod {
  kind: SummaryKind
  /** Its first day, `YYYY-MM-DD`: what "sent" is kept as. */
  key: string
  /** Its last day, `YYYY-MM-DD`. */
  last: string
  from: Date
  to: Date
  /** The days it is set against: a week earlier either way. */
  previousFrom: Date
  previousTo: Date
  /** Each day's start, for the weekly bar. */
  days: Date[]
}

export interface SummarySchedule {
  summary_mode: SummaryMode
  summary_hour: number
  summary_weekday: number
}

/** The hour of the day in Turkey, 0–23. */
export const turkishHour = (at: Date): number =>
  Math.floor(((at.getTime() + TURKEY_OFFSET_MS) % DAY_MS) / HOUR_MS)

/** The day of the week in Turkey, ISO: 1 Monday … 7 Sunday. */
export const turkishWeekday = (at: Date): number =>
  new Date(at.getTime() + TURKEY_OFFSET_MS).getUTCDay() || 7

function periodOf(kind: SummaryKind, now: Date): SummaryPeriod {
  const today = startOfTurkishDay(now).getTime()
  const length = kind === "daily" ? 1 : 7
  const from = today - length * DAY_MS
  return {
    kind,
    key: turkishDay(new Date(from)),
    last: turkishDay(new Date(today - DAY_MS)),
    from: new Date(from),
    to: new Date(today),
    previousFrom: new Date(from - 7 * DAY_MS),
    previousTo: new Date(today - 7 * DAY_MS),
    days: Array.from({ length }, (_, index) => new Date(from + index * DAY_MS)),
  }
}

/** Yesterday, against the same weekday a week before. */
export const dailyPeriod = (now: Date): SummaryPeriod => periodOf("daily", now)

/** The seven days before today, against the seven before them. */
export const weeklyPeriod = (now: Date): SummaryPeriod => periodOf("weekly", now)

/** The period a key names (a retry, a sample); null for a key that is no day. */
export function periodFromKey(kind: SummaryKind, key: string): SummaryPeriod | null {
  const from = turkishDayStart(key)
  if (!from) {
    return null
  }
  return periodOf(kind, new Date(from.getTime() + (kind === "daily" ? 1 : 7) * DAY_MS))
}

/** The kinds a mode sends. */
export const kindsOf = (mode: SummaryMode): SummaryKind[] =>
  mode === "both" ? ["daily", "weekly"] : mode === "off" ? [] : [mode]

/**
 * The periods due at `now`: from the hour on, for LATE_HOURS (not past
 * midnight: the day's own), the weekly one on its day only.
 */
export function duePeriods(schedule: SummarySchedule, now: Date): SummaryPeriod[] {
  const hour = turkishHour(now)
  if (hour < schedule.summary_hour || hour >= schedule.summary_hour + LATE_HOURS) {
    return []
  }
  return kindsOf(schedule.summary_mode).flatMap((kind) => {
    if (kind === "weekly" && turkishWeekday(now) !== schedule.summary_weekday) {
      return []
    }
    return [periodOf(kind, now)]
  })
}
