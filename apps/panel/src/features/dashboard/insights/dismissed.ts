/**
 * Insights hidden "bu hafta" in this browser: kept in localStorage as
 * `<insight key>@<ISO week>`, so a hidden one comes back next week if it
 * still holds. Nothing is kept on the server; a browser that refuses
 * storage simply shows them all.
 */

const STORAGE_KEY = "qticaret.dashboard.insights.hidden"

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

function stored(): string[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((entry) => typeof entry === "string") : []
  } catch {
    return []
  }
}

/** The insight keys hidden this week. */
export function hiddenThisWeek(now: Date = new Date()): Set<string> {
  const suffix = `@${isoWeek(now)}`
  return new Set(
    stored()
      .filter((entry) => entry.endsWith(suffix))
      .map((entry) => entry.slice(0, -suffix.length))
  )
}

/** Hides an insight until the week ends; earlier weeks' entries are dropped on the way. */
export function hideThisWeek(key: string, now: Date = new Date()): void {
  const week = isoWeek(now)
  const kept = stored().filter((entry) => entry.endsWith(`@${week}`))
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([...new Set([...kept, entryOf(key, week)])])
    )
  } catch {
    // Private mode or a full store: hidden until the page reloads
  }
}
