/**
 * How long the international market sells on its last rate (docs/24 §3
 * D1-2): the job runs on weekdays at 16:00 Istanbul (13:00 UTC). Past
 * this many runs without a successful one, the prices are not trusted
 * any more and international sales stop until a run succeeds (security
 * review of PR #540, M2): a fetch that keeps failing, or a rate past the
 * daily guard nobody accepted, can no longer sell on an old rate forever.
 */
export const STALE_AFTER_MISSED_RUNS = 3

/** The job's hour, UTC (`jobs/exchange-rates.ts`, "0 13 * * 1-5"). */
const RUN_HOUR_UTC = 13

const DAY_MS = 24 * 60 * 60 * 1000

/** The weekday run times after `since` up to and including `now`. */
export function missedRuns(since: Date, now: Date): number {
  if (now.getTime() <= since.getTime()) {
    return 0
  }
  let count = 0
  const day = new Date(
    Date.UTC(since.getUTCFullYear(), since.getUTCMonth(), since.getUTCDate(), RUN_HOUR_UTC)
  )
  for (let at = day.getTime(); at <= now.getTime(); at += DAY_MS) {
    const weekday = new Date(at).getUTCDay()
    if (at > since.getTime() && weekday !== 0 && weekday !== 6) {
      count += 1
    }
  }
  return count
}

/** Whether a market priced last at `appliedAt` (null: never) sells on too old a rate at `now`. */
export function ratesStale(appliedAt: Date | string | null, now: Date): boolean {
  if (appliedAt === null) {
    return true
  }
  return missedRuns(new Date(appliedAt), now) >= STALE_AFTER_MISSED_RUNS
}
