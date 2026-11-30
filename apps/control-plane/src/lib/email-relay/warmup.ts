/**
 * A new shop's marketing warm-up (adr/0090 §5, docs/27 M1): mailbox
 * providers trust a domain that grows slowly, so a shop's first weeks send
 * fewer marketing e-mails a day. Day 1 is the day SES took its first
 * relayed marketing message (`warmup_started_at`; none yet: day 1; an
 * order's e-mail never starts it). A step is reached by its day and by the
 * marketing e-mails SES took on the ramp so far (`warmup_sent`): a shop
 * that sent little stays on a low step however old it is, so its first
 * large campaign is still spread out. Transactional e-mail (an order, a
 * reset) never waits for it; the day's cap (`CP_EMAIL_DAILY_CAP`) still
 * holds over both.
 *
 * A ramp held by its reputation (`warmup_held_at`: bounces or complaints
 * past the line over the last week) stays on the step it reached; when the
 * rate is clean again its start moves on by the held time. The staff may
 * set the shop's own limit (`warmup_override`: any number; a large one ends
 * the warm-up, the cap still holds; 0 stops the shop's marketing).
 */

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * The steps: through day `untilDay`, `limit` marketing e-mails a day, once
 * `minSent` went on the ramp before it (the first step needs none).
 */
export const WARMUP_STEPS: readonly { untilDay: number; limit: number; minSent: number }[] =
  Object.freeze([
    { untilDay: 3, limit: 200, minSent: 0 },
    { untilDay: 7, limit: 1000, minSent: 300 },
    { untilDay: 14, limit: 3000, minSent: 2000 },
  ])

/** The ramp's length: past it (and `WARMUP_DONE_SENT` sent) only the day's cap holds. */
export const WARMUP_DAYS = Math.max(...WARMUP_STEPS.map((step) => step.untilDay))
/** Marketing e-mails on the ramp that end it, with its days. */
export const WARMUP_DONE_SENT = 8000

/** adr/0050's lines: a complaint rate of 0.3 %, a permanent bounce rate of 5 %. */
export const WARMUP_COMPLAINT_RATE = 0.003
export const WARMUP_BOUNCE_RATE = 0.05
/** The week the rates are read over. */
export const WARMUP_REPUTATION_MS = 7 * DAY_MS

export interface WarmupState {
  startedAt: Date | null
  heldAt: Date | null
  override: number | null
  /** Marketing e-mails SES took on the ramp so far. */
  sent: number
}

/** The warm-up's day number (1 on the first day), counted to the hold when held. */
export function warmupDay(state: WarmupState, now: Date): number {
  if (!state.startedAt) {
    return 1
  }
  const until = state.heldAt && state.heldAt < now ? state.heldAt : now
  return Math.max(1, Math.floor((until.getTime() - state.startedAt.getTime()) / DAY_MS) + 1)
}

/** The step reached (its index; `WARMUP_STEPS.length`: the ramp is over), by day and volume. */
export function warmupStep(state: WarmupState, now: Date): number {
  const day = warmupDay(state, now)
  const byDay = WARMUP_STEPS.findIndex((step) => day <= step.untilDay)
  const byDays = byDay === -1 ? WARMUP_STEPS.length : byDay
  let byVolume = 0
  const needs = [...WARMUP_STEPS.map((step) => step.minSent), WARMUP_DONE_SENT]
  while (byVolume < WARMUP_STEPS.length && state.sent >= (needs[byVolume + 1] ?? Infinity)) {
    byVolume += 1
  }
  return Math.min(byDays, byVolume)
}

/** The shop's marketing e-mails allowed today: the staff's, the ramp's step, or the cap. */
export function warmupLimit(state: WarmupState, now: Date, dailyCap: number): number {
  if (state.override !== null) {
    return Math.min(state.override, dailyCap)
  }
  const step = WARMUP_STEPS[warmupStep(state, now)]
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
