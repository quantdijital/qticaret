/**
 * A new shop's marketing warm-up (adr/0090 §5, docs/27 M1): mailbox
 * providers trust a domain that grows slowly, so a shop's first weeks send
 * fewer marketing e-mails a day. Day 1 is the day SES took its first
 * relayed message (`warmup_started_at`; none yet: day 1). Transactional
 * e-mail (an order, a reset) never waits for it; the day's cap
 * (`CP_EMAIL_DAILY_CAP`) still holds over both.
 *
 * A ramp held by its reputation (`warmup_held_at`: bounces or complaints
 * past the line over the last week) stays on the step it reached; when the
 * rate is clean again its start moves on by the held time. The staff may
 * set the shop's own limit (`warmup_override`: any number; a large one ends
 * the warm-up, the cap still holds).
 */

const DAY_MS = 24 * 60 * 60 * 1000

/** The steps: through day `untilDay`, `limit` marketing e-mails a day. */
export const WARMUP_STEPS: readonly { untilDay: number; limit: number }[] = Object.freeze([
  { untilDay: 3, limit: 200 },
  { untilDay: 7, limit: 1000 },
  { untilDay: 14, limit: 3000 },
])

/** The ramp's length: past it only the day's cap holds. */
export const WARMUP_DAYS = Math.max(...WARMUP_STEPS.map((step) => step.untilDay))

/** adr/0050's lines: a complaint rate of 0.3 %, a permanent bounce rate of 5 %. */
export const WARMUP_COMPLAINT_RATE = 0.003
export const WARMUP_BOUNCE_RATE = 0.05
/** The week the rates are read over. */
export const WARMUP_REPUTATION_MS = 7 * DAY_MS

export interface WarmupState {
  startedAt: Date | null
  heldAt: Date | null
  override: number | null
}

/** The warm-up's day number (1 on the first day), counted to the hold when held. */
export function warmupDay(state: WarmupState, now: Date): number {
  if (!state.startedAt) {
    return 1
  }
  const until = state.heldAt && state.heldAt < now ? state.heldAt : now
  return Math.max(1, Math.floor((until.getTime() - state.startedAt.getTime()) / DAY_MS) + 1)
}

/** The shop's marketing e-mails allowed today: the staff's, the ramp's step, or the cap. */
export function warmupLimit(state: WarmupState, now: Date, dailyCap: number): number {
  if (state.override !== null) {
    return Math.min(state.override, dailyCap)
  }
  const day = warmupDay(state, now)
  const step = WARMUP_STEPS.find((candidate) => day <= candidate.untilDay)
  return Math.min(step?.limit ?? dailyCap, dailyCap)
}

/** Does a week's reputation hold the ramp? Any complaint or bounce rate past its line does. */
export function reputationHolds(stats: {
  sent: number
  bounces: number
  complaints: number
}): boolean {
  if (stats.bounces === 0 && stats.complaints === 0) {
    return false
  }
  // Suppressions with nothing sent are read against one message: they hold it
  const sent = Math.max(stats.sent, 1)
  return (
    stats.complaints / sent > WARMUP_COMPLAINT_RATE || stats.bounces / sent > WARMUP_BOUNCE_RATE
  )
}
