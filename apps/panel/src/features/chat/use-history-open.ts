import { useState, useSyncExternalStore } from "react"

/**
 * The chat page's history column. From 1280 px on it is docked beside the
 * thread, shown or folded as the person last chose (kept in the browser;
 * storage may be off, then the choice lasts until the page is left).
 * Narrower (a tablet, a laptop with the menu open, a phone), the thread
 * needs the width: the history opens as a drawer instead.
 */

const KEY = "qt.chat.history"
const NARROW = "(max-width: 1279px)"

// Without media queries (a test's DOM) the viewport reads as wide
const supported = () => typeof window.matchMedia === "function"

const subscribe = (onChange: () => void) => {
  if (!supported()) {
    return () => undefined
  }
  const media = window.matchMedia(NARROW)
  media.addEventListener("change", onChange)
  return () => {
    media.removeEventListener("change", onChange)
  }
}

const dockedNow = () => !supported() || !window.matchMedia(NARROW).matches

function kept(): boolean {
  try {
    return window.localStorage.getItem(KEY) !== "closed"
  } catch {
    return true
  }
}

/** Whether the column is docked (wide enough), whether it is shown, and the way to show or fold it. */
export function useHistoryOpen(): {
  docked: boolean
  open: boolean
  setOpen: (open: boolean) => void
} {
  const docked = useSyncExternalStore(subscribe, dockedNow, () => true)
  const [open, setShown] = useState(kept)
  const setOpen = (next: boolean) => {
    setShown(next)
    try {
      window.localStorage.setItem(KEY, next ? "open" : "closed")
    } catch {
      // Not remembered this time
    }
  }
  return { docked, open, setOpen }
}
