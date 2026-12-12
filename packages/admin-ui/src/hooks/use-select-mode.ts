import { useEffect, useRef, useSyncExternalStore } from "react"

/**
 * Picking several rows on a phone (spec §5): a long press on a row, or
 * "Seç" in the top bar, starts it; "Bitti" ends it and lets the rows go.
 * While it lasts, a tap picks or lets go of a row and the page's bulk
 * actions stand where the tab bar was. One list on a screen can pick.
 */
export interface SelectModeState {
  /** A list on screen can pick (the top bar offers "Seç"). */
  available: boolean
  active: boolean
}

let lists = 0
let state: SelectModeState = { available: false, active: false }
const listeners = new Set<() => void>()

function publish(next: SelectModeState) {
  if (next.available === state.available && next.active === state.active) {
    return
  }
  state = next
  for (const listener of listeners) {
    listener()
  }
}

/** Starts or ends picking; ending lets the picked rows go (`useSelectableList`). */
export function setSelectMode(active: boolean) {
  publish({ available: state.available, active: active && state.available })
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useSelectMode(): SelectModeState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => state
  )
}

/**
 * A list that can pick, while `on` (a phone, with a bulk action): the top
 * bar offers "Seç"; when picking ends, `onEnd` lets its rows go. Leaving
 * the screen ends it.
 */
export function useSelectableList(on: boolean, onEnd: () => void): SelectModeState {
  const mode = useSelectMode()
  const end = useRef(onEnd)
  useEffect(() => {
    end.current = onEnd
  })
  useEffect(() => {
    if (!on) {
      return undefined
    }
    lists += 1
    publish({ available: true, active: state.active })
    return () => {
      lists -= 1
      publish({ available: lists > 0, active: lists > 0 && state.active })
    }
  }, [on])
  const was = useRef(mode.active)
  useEffect(() => {
    if (was.current && !mode.active) {
      end.current()
    }
    was.current = mode.active
  }, [mode.active])
  return mode
}
