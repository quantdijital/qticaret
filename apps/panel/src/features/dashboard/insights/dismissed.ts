/**
 * Insights hidden "bu hafta" in this browser: kept in localStorage as
 * `<insight key>@<ISO week>`, so a hidden one comes back next week if it
 * still holds. Each signed-in person has their own list (the key holds
 * their user id), so one hiding a row does not hide it for another on the
 * same browser; the older shared list is simply never read again. Nothing
 * is kept on the server; a browser that refuses storage simply shows them
 * all.
 */

const STORAGE_PREFIX = "qticaret.dashboard.insights.hidden"

const storageKey = (userId: string) => `${STORAGE_PREFIX}.${userId}`

const DAY_MS = 86_400_000

/** The ISO week of a day in the browser's time, as `2026-W49`. */
export function isoWeek(at: Date): string {
  const day = new Date(Date.UTC(at.getFullYear(), at.getMonth(), at.getDate()))
  // The week belongs to the year of its Thursday
  day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7))
  const yearStart = Date.UTC(day.getUTCFullYear(), 0, 1)
  const week = Math.ceil(((day.getTime() - yearStart) / DAY_MS + 1) / 7)
  return `${String(day.getUTCFullYear())}-W${String(week).padStart(2, "0")}`
}

const entryOf = (key: string, week: string) => `${key}@${week}`

function stored(userId: string): string[] {
  try {
    const raw = window.localStorage.getItem(storageKey(userId))
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((entry) => typeof entry === "string") : []
  } catch {
    return []
  }
}

/** The insight keys the person hid this week. */
export function hiddenThisWeek(userId: string, now: Date = new Date()): Set<string> {
  const suffix = `@${isoWeek(now)}`
  return new Set(
    stored(userId)
      .filter((entry) => entry.endsWith(suffix))
      .map((entry) => entry.slice(0, -suffix.length))
  )
}

/** Hides an insight until the week ends; earlier weeks' entries are dropped on the way. */
export function hideThisWeek(userId: string, key: string, now: Date = new Date()): void {
  const week = isoWeek(now)
  const kept = stored(userId).filter((entry) => entry.endsWith(`@${week}`))
  try {
    window.localStorage.setItem(
      storageKey(userId),
      JSON.stringify([...new Set([...kept, entryOf(key, week)])])
    )
    // The shared list of before (one key for every person) goes on the way
    window.localStorage.removeItem(STORAGE_PREFIX)
  } catch {
    // Private mode or a full store: hidden until the page reloads
  }
}
