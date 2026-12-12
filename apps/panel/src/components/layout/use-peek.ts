import { createContext, useCallback, useContext, useEffect, useRef } from "react"
import type { RefObject } from "react"

// A pointer sweeping across the menu does not open it; one stopping on it does, at once
const PEEK_OPEN_MS = 50
const PEEK_CLOSE_MS = 220

/**
 * Holds the peeking menu open while something it owns is open: the
 * account menu, an item's card. Their content sits in a portal outside the
 * menu, so the pointer (or the keyboard) going into it leaves the menu;
 * folding then would move the trigger, re-anchor the content and open the
 * menu again, over and over (the owner, 2026-12-11).
 */
const PeekHoldContext = createContext<(held: boolean) => void>(() => undefined)
export const PeekHoldProvider = PeekHoldContext.Provider

/** While `open`, the peeking menu stays open; once closed it folds if the pointer is out. */
export function useHoldPeek(open: boolean) {
  const hold = useContext(PeekHoldContext)
  useEffect(() => {
    if (!open) {
      return
    }
    hold(true)
    return () => {
      hold(false)
    }
  }, [open, hold])
}

/**
 * The "auto" menu's pointer handling: open on resting, fold a moment after
 * leaving, never while held; released with the pointer outside, it folds once.
 */
export function usePeek(
  onPeek: ((open: boolean) => void) | undefined,
  /** The sidebar: still pointed at when a hold ends, it stays open. */
  box: RefObject<HTMLElement | null>
) {
  const timer = useRef<number | undefined>(undefined)
  const holds = useRef(0)
  const inside = useRef(false)
  const latest = useRef(onPeek)
  useEffect(() => {
    latest.current = onPeek
  })
  useEffect(
    () => () => {
      window.clearTimeout(timer.current)
    },
    []
  )
  const later = useCallback(
    (open: boolean) => {
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(
        () => {
          if (!open && (holds.current > 0 || box.current?.matches(":hover"))) {
            return
          }
          latest.current?.(open)
        },
        open ? PEEK_OPEN_MS : PEEK_CLOSE_MS
      )
    },
    [box]
  )
  const hold = useCallback(
    (held: boolean) => {
      holds.current = Math.max(0, holds.current + (held ? 1 : -1))
      if (held) {
        window.clearTimeout(timer.current)
      } else if (holds.current === 0 && !inside.current) {
        later(false)
      }
    },
    [later]
  )
  const enter = useCallback(() => {
    inside.current = true
    later(true)
  }, [later])
  const leave = useCallback(() => {
    inside.current = false
    if (holds.current === 0) {
      later(false)
    }
  }, [later])
  return { hold, enter, leave }
}
