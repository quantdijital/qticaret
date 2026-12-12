import { useEffect, useSyncExternalStore } from "react"

/**
 * What the phone's top app bar shows (`MobileTopBar`), set by the page in
 * view: the elements a `PageHeader` draws into (its back link, its title,
 * its actions) and whether the page is pushed (it has a way back). No bar
 * mounted (a panel without the phone shell, a test): `host` is false and a
 * page header draws itself as on a wide screen.
 */
export interface MobileBarState {
  host: boolean
  leading: HTMLElement | null
  title: HTMLElement | null
  trailing: HTMLElement | null
  pushed: boolean
}

let state: MobileBarState = {
  host: false,
  leading: null,
  title: null,
  trailing: null,
  pushed: false,
}
const listeners = new Set<() => void>()

/** Changes part of the bar's state; readers render again only when something did change. */
export function setMobileBar(next: Partial<MobileBarState>) {
  const changed = (Object.keys(next) as (keyof MobileBarState)[]).some(
    (key) => next[key] !== state[key]
  )
  if (!changed) {
    return
  }
  state = { ...state, ...next }
  for (const listener of listeners) {
    listener()
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** The bar's state, read where it is drawn into or from. */
export function useMobileBar(): MobileBarState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => state
  )
}

/** The page's part in the bar while it is shown: a pushed screen has its back link. */
export function useMobileBarPage(pushed: boolean, active: boolean) {
  useEffect(() => {
    if (!active) {
      return
    }
    setMobileBar({ pushed })
    return () => {
      setMobileBar({ pushed: false })
    }
  }, [pushed, active])
}
