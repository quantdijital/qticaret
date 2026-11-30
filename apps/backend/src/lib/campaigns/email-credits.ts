import { EMAIL_CREDIT_WARN_RATIO, emailCreditsRemaining } from "@qticaret/types/control-plane"
import type { EmailCreditsStatus } from "@qticaret/types/control-plane"

/**
 * Marketing e-mail credits as a campaign sees them (docs/27 M2). They are
 * enforced only where the relay sends (`EMAIL_TRANSPORT=relay`, no shop
 * mail server of its own): the relay takes a credit per marketing message
 * and refuses with `credits_exhausted` past the last. Through Resend or
 * the shop's SMTP they are information only. Pure rules; the reads are
 * the caller's.
 */

export interface CreditFit {
  /** Whether a send stops when they run out (the relay sends). */
  enforced: boolean
  /** Credits left in all (the month's allowance, then bought ones). */
  remaining: number
  /** Recipients past the credits left (0: they all fit). */
  short: number
}

/**
 * How an audience fits the credits left (the scheduling warning); null
 * when the credits cannot be read (the warning is not given, the relay
 * still decides).
 */
export function creditFit(
  audience: number,
  status: EmailCreditsStatus | null,
  enforced: boolean
): CreditFit | null {
  if (status === null) {
    return null
  }
  const remaining = emailCreditsRemaining(status)
  return { enforced, remaining, short: Math.max(0, audience - remaining) }
}

/** How many of a turn's recipients may go now: all when not enforced, else the credits left. */
export const sendableNow = (batch: number, fit: CreditFit | null): number =>
  fit?.enforced ? Math.min(batch, fit.remaining) : batch

export type CreditLevel = "warn" | "exhausted"

/**
 * The level the month's use reached, for the staff's bell: `exhausted`
 * when nothing is left, `warn` when 80% of the month's allowance is used
 * (and bought credits do not cover the rest of it); null below.
 */
export function creditLevel(status: EmailCreditsStatus): CreditLevel | null {
  const remaining = emailCreditsRemaining(status)
  if (remaining <= 0 && (status.plan_allowance > 0 || status.used_this_month > 0)) {
    return "exhausted"
  }
  if (status.plan_allowance <= 0) {
    return null
  }
  // What is left counted against the allowance: bought credits push it back
  // (no `1 - ratio` here: 0.19999… would miss exactly 80%)
  return status.plan_allowance - remaining >= status.plan_allowance * EMAIL_CREDIT_WARN_RATIO
    ? "warn"
    : null
}

/** Whether the month's transactional e-mail passed the fair-use line (a warning, never a stop). */
export const pastFairUse = (status: EmailCreditsStatus): boolean =>
  status.transactional_this_month > status.transactional_fair_use
