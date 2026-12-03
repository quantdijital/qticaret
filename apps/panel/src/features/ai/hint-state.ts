/**
 * Where the browser remembers the connect tip was closed: the time it was
 * closed. Closed, the ✨ buttons of a task no service can run stay hidden
 * for `AI_HINT_DAYS` (2026-12-03: with the platform's credits the default
 * a shop seldom has none, and a tip closed once must not hide AI for
 * good); then the tip comes back. A button with a usable service is never
 * hidden by it (`ai-button.tsx`).
 */
export const AI_HINT_KEY = "qt.panel.ai.hint.dismissed"

export const AI_HINT_DAYS = 7

const DAY_MS = 24 * 60 * 60 * 1000

export function hintClosed(now: number = Date.now()): boolean {
  try {
    const stored = window.localStorage.getItem(AI_HINT_KEY)
    // The old value "1" (closed for good, before 2026-12-03) carries no time: the tip comes back
    const closedAt = stored === null ? Number.NaN : Number(stored)
    if (!Number.isFinite(closedAt) || closedAt < 1_000_000_000_000) {
      return false
    }
    return now - closedAt < AI_HINT_DAYS * DAY_MS
  } catch {
    return false
  }
}

export function closeHint(now: number = Date.now()): void {
  try {
    window.localStorage.setItem(AI_HINT_KEY, String(now))
  } catch {
    // A browser that keeps nothing: closed for this visit only
  }
}
