import { useRef } from "react"
import type { PointerEvent } from "react"

/** From here up a window is a side panel; under it a sheet from the bottom edge (`md`). */
export const PANEL_QUERY = "(min-width: 48rem)"

/** Whether windows are side panels here (a test's document answers no). */
export const panelsWide = (): boolean =>
  typeof window.matchMedia === "function" && window.matchMedia(PANEL_QUERY).matches

const SNAP = "translate 200ms cubic-bezier(0.2, 0, 0, 1)"

interface Drag {
  node: HTMLElement
  from: number
  moved: number
}

/**
 * A bottom sheet's handle (phones): drag it down to let the sheet go (as
 * Esc would, so a form's unsaved-change question still asks), drag it up
 * to open it to the full height (`data-detent="full"`), a short drag
 * snaps back. Our own few lines over Radix's dialog; no drawer package.
 */
export function useSheetDrag() {
  const drag = useRef<Drag | null>(null)

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    if (panelsWide()) {
      return
    }
    const node = event.currentTarget.closest<HTMLElement>("[data-sheet]")
    if (!node) {
      return
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    node.style.transition = "none"
    drag.current = { node, from: event.clientY, moved: 0 }
  }

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const current = drag.current
    if (!current) {
      return
    }
    current.moved = event.clientY - current.from
    // Down follows the finger; up only says "taller", on release
    current.node.style.translate = `0 ${String(Math.max(0, current.moved))}px`
  }

  const onPointerUp = () => {
    const current = drag.current
    drag.current = null
    if (!current) {
      return
    }
    const { node, moved } = current
    node.style.transition = SNAP
    const full = node.dataset["detent"] === "full"
    if (moved < -32) {
      node.dataset["detent"] = "full"
    } else if (full && moved > 64 && moved < node.offsetHeight * 0.45) {
      delete node.dataset["detent"]
    } else if (moved > Math.min(140, node.offsetHeight * 0.3)) {
      // Let go: it leaves from where the finger left it (a guard that keeps it open snaps it back)
      node.ownerDocument.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      )
      requestAnimationFrame(() => {
        if (node.isConnected && node.dataset["state"] === "open") {
          node.style.translate = ""
        }
      })
      return
    }
    node.style.translate = ""
  }

  return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp }
}
