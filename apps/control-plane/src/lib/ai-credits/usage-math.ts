import { MedusaError } from "@medusajs/framework/utils"
import { AI_USAGE_MONTHS_BACK } from "./settings"
import { istanbulMonth, nextMonthStart } from "./period"

/**
 * The usage statement's arithmetic (docs/23), kept apart from the reads so
 * the month's bounds, the margin and the allowance's share are tested on
 * their own. Money is in millionths of a US dollar (the providers'
 * estimates, K12, and the platform's credit value): whole numbers only.
 */

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/

export interface UsagePeriod {
  /** `YYYY-MM`, an Istanbul month: the wallet's own (`plan_period`, K5). */
  period: string
  /** Its first instant (its first day, 00:00 at UTC+3). */
  from: Date
  /** The next month's first instant: the window is `[from, to)`. */
  to: Date
  /** Whether it is the month `now` is in (its closing balance is today's). */
  current: boolean
}

const monthIndex = (period: string): number => {
  const match = MONTH.exec(period)
  if (!match) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "cp.ai_usage_period_invalid")
  }
  return Number(match[1]) * 12 + Number(match[2]) - 1
}

/**
 * A statement's month: the one asked for, else the current one. A month
 * still to come, or more than `AI_USAGE_MONTHS_BACK` months before the
 * current one, is refused.
 */
export function usagePeriodOf(asked: string | undefined, now: Date): UsagePeriod {
  const thisMonth = istanbulMonth(now)
  const period = asked ?? thisMonth
  const back = monthIndex(thisMonth) - monthIndex(period)
  if (back < 0) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "cp.ai_usage_period_future")
  }
  if (back > AI_USAGE_MONTHS_BACK) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "cp.ai_usage_period_too_old")
  }
  return {
    period,
    from: new Date(`${period}-01T00:00:00+03:00`),
    to: new Date(`${nextMonthStart(period)}T00:00:00+03:00`),
    current: back === 0,
  }
}

export interface Valued {
  /** Credits at the platform's credit value. */
  sale_value_micros: number
  /** The sale value less the providers' estimated cost; below 0 the platform lost on it. */
  margin_micros: number
}

/** What `credits` sell for and what is left of it after `costMicros`. */
export function valued(credits: number, costMicros: number, creditValueMicros: number): Valued {
  const sale = credits * creditValueMicros
  return { sale_value_micros: sale, margin_micros: sale - costMicros }
}

/** The share of a month's grant used, 0…n (past 1: the grant ran out and more was spent); null without a grant. */
export const usedRatio = (used: number, allowance: number): number | null =>
  allowance > 0 ? Math.round((used / allowance) * 10_000) / 10_000 : null

/**
 * The month's grant to measure against: what the ledger granted in it
 * (`grant_plan_monthly`), else, for the current month not yet rolled, what
 * its package gives now; a past month without a grant had none.
 */
export const allowanceFor = (
  grantedInPeriod: number,
  grantNow: number,
  current: boolean
): number => (grantedInPeriod > 0 ? grantedInPeriod : current ? grantNow : 0)

/**
 * Informational only (no invoice is made): what a post-paid shop would be
 * billed, the credits used past its month's grant at the credit's value.
 */
export function wouldBeInvoice(used: number, allowance: number, creditValueMicros: number) {
  const credits = Math.max(used - allowance, 0)
  return { credits, value_micros: credits * creditValueMicros, informational: true as const }
}

/** A day far above its pace: today's spend over five times the 30 days' daily average. */
export const SPIKE_FACTOR = 5

export function spikeOf(today: number, previous30Days: number) {
  const average = previous30Days / 30
  return {
    today,
    daily_average_30d: Math.round(average * 100) / 100,
    flagged: average > 0 && today > SPIKE_FACTOR * average,
  }
}

/** A shop's credits now (`balance_now`): the month's grant once rolled, and bought credits not past their day. */
export function balanceNowOf(
  wallet:
    | {
        plan_balance: number
        plan_period: string | null
        purchased_balance: number
        purchased_expires_at: Date | null
      }
    | undefined,
  grantNow: number,
  now: Date
): { plan: number; purchased: number; total: number } {
  // A wallet whose month is behind (or none) gets this month's grant on its next touch
  const plan =
    wallet && wallet.plan_period !== null && wallet.plan_period >= istanbulMonth(now)
      ? wallet.plan_balance
      : grantNow
  const purchased =
    wallet &&
    (wallet.purchased_expires_at === null ||
      new Date(wallet.purchased_expires_at).getTime() > now.getTime())
      ? wallet.purchased_balance
      : 0
  return { plan, purchased, total: plan + purchased }
}
