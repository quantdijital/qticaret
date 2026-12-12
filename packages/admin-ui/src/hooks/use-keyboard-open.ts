import { useSyncExternalStore } from "react"

// Less than this between the window and what is in view is the browser's own bars moving
const KEYBOARD_MIN_PX = 120

const NOT_TYPED = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
])

/** Whether focus is in a field the on-screen keyboard opens for. */
function typing(element: Element | null): boolean {
  if (element instanceof HTMLTextAreaElement) {
    return !element.readOnly
  }
  if (element instanceof HTMLInputElement) {
    return !element.readOnly && !NOT_TYPED.has(element.type)
  }
  return element instanceof HTMLElement && element.isContentEditable
}

let open = false
const listeners = new Set<() => void>()

/**
 * The keyboard's height into `--kb` (fixed bottom bars ride on it) and
 * `data-keyboard` on the root while it is up (spec §9). iOS keeps the
 * layout and shrinks the visual viewport: the difference is the keyboard.
 * Chrome on Android resizes the layout (`interactive-widget`), so there the
 * difference is 0 and a focused text field on a touch screen says it.
 */
function measure() {
  const viewport = window.visualViewport
  const inset = viewport
    ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
    : 0
  const height = inset > KEYBOARD_MIN_PX ? inset : 0
  const touch = window.matchMedia("(pointer: coarse)").matches
  const next = height > 0 || (touch && typing(document.activeElement))
  const root = document.documentElement
  root.style.setProperty("--kb", `${String(height)}px`)
  root.toggleAttribute("data-keyboard", next)
  if (next !== open) {
    open = next
    for (const listener of listeners) {
      listener()
    }
  }
}

// Focus settles after the event: measured on the next frame
const later = () => {
  requestAnimationFrame(measure)
}

function start() {
  window.visualViewport?.addEventListener("resize", measure)
  window.visualViewport?.addEventListener("scroll", measure)
  document.addEventListener("focusin", later)
  document.addEventListener("focusout", later)
  measure()
}

function stop() {
  window.visualViewport?.removeEventListener("resize", measure)
  window.visualViewport?.removeEventListener("scroll", measure)
  document.removeEventListener("focusin", later)
  document.removeEventListener("focusout", later)
  document.documentElement.style.removeProperty("--kb")
  document.documentElement.removeAttribute("data-keyboard")
  open = false
}

function subscribe(listener: () => void) {
  if (typeof window.matchMedia !== "function") {
    return () => undefined
  }
  listeners.add(listener)
  if (listeners.size === 1) {
    start()
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      stop()
    }
  }
}

/** Whether the on-screen keyboard is up; keeps `--kb` and `data-keyboard` while anything reads it. */
export function useKeyboardOpen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => open,
    () => false
  )
}
