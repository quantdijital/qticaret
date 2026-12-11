import { useBlocker } from "@tanstack/react-router"
import { closeOpenSheet } from "@/features/native/back-button"

const SCROLL_KEY = "qt.tabScroll."

/** How long a tab's page may take to grow tall enough for where it was left. */
const RESTORE_MS = 1500

/** Where a tab was left, kept with the screen it was on (spec §3: each tab its own place). */
export function saveTabScroll(key: string, href: string): void {
  try {
    window.sessionStorage.setItem(SCROLL_KEY + key, JSON.stringify({ href, y: window.scrollY }))
  } catch {
    // Private mode without storage: the tab opens at its top
  }
}

/** Where the tab was left on that screen; none for another screen or never. */
export function savedTabScroll(key: string, href: string): number | null {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(SCROLL_KEY + key) ?? "null") as {
      href?: string
      y?: number
    } | null
    return saved?.href === href && typeof saved.y === "number" ? saved.y : null
  } catch {
    return null
  }
}

/**
 * Scrolls back to where the tab was left once its page is tall enough
 * (its list may still be loading); gives up after a moment, or as soon as
 * the person scrolls themselves.
 */
export function restoreTabScroll(y: number): void {
  if (y <= 0) {
    return
  }
  const until = performance.now() + RESTORE_MS
  let touched = false
  const stop = () => {
    touched = true
  }
  window.addEventListener("touchstart", stop, { once: true, passive: true })
  window.addEventListener("wheel", stop, { once: true, passive: true })
  const step = () => {
    if (touched) {
      return
    }
    if (document.documentElement.scrollHeight - window.innerHeight >= y) {
      window.scrollTo({ top: y })
      return
    }
    if (performance.now() < until) {
      window.requestAnimationFrame(step)
    }
  }
  window.requestAnimationFrame(step)
}

const phoneNow = () =>
  typeof window.matchMedia === "function" && window.matchMedia("(max-width: 767px)").matches

/**
 * The browser's back on a phone (a PWA's or Android's gesture): an open
 * sheet, window or menu closes and the screen stays (spec §6).
 */
export function usePhoneBack(): void {
  useBlocker({
    shouldBlockFn: ({ action }) => action === "BACK" && phoneNow() && closeOpenSheet(),
    enableBeforeUnload: false,
  })
}
