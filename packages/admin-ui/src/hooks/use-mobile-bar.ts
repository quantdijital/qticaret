import { useEffect, useSyncExternalStore } from "react"
import type { RefObject } from "react"

/**
 * What the phone's top app bar shows (`MobileTopBar`), set by the page in
 * view: the elements a `PageHeader` draws into (its back link, its title,
 * its actions), whether the page is pushed (a record: back and the title
 * always in the bar) and whether a root page's large title has scrolled
 * under the bar (the bar then shows it small). No bar mounted (a panel
 * without the phone shell, a test): `host` is false and a page header
 * draws itself as on a wide screen.
 */
export interface MobileBarState {
  host: boolean
  leading: HTMLElement | null
  title: HTMLElement | null
  trailing: HTMLElement | null
  pushed: boolean
  collapsed: boolean
}

let state: MobileBarState = {
  host: false,
  leading: null,
  title: null,
  trailing: null,
  pushed: false,
  collapsed: false,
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

/**
 * The page's part in the bar while it is shown: pushed or a root, and for
 * a root its large title watched (`heading`): once it has gone under the
 * bar, the bar shows the title small and its hairline. An
 * IntersectionObserver, no scroll listener (spec §4).
 */
export function useMobileBarPage(
  pushed: boolean,
  heading: RefObject<HTMLElement | null>,
  active: boolean
) {
  useEffect(() => {
    if (!active) {
      return
    }
    setMobileBar({ pushed, collapsed: false })
    const el = heading.current
    if (pushed || !el || typeof IntersectionObserver !== "function") {
      return () => {
        setMobileBar({ pushed: false, collapsed: false })
      }
    }
    // The bar covers the top of the screen: the title counts as gone once it is under it
    const bar =
      document.querySelector<HTMLElement>("[data-slot=mobile-top-bar]")?.offsetHeight ?? 44
    const watcher = new IntersectionObserver(
      ([entry]) => {
        if (entry) {
          // The root's top is already below the bar (the margin)
          const above = entry.boundingClientRect.top < (entry.rootBounds?.top ?? bar)
          setMobileBar({ collapsed: !entry.isIntersecting && above })
        }
      },
      { rootMargin: `-${String(bar)}px 0px 0px 0px` }
    )
    watcher.observe(el)
    return () => {
      watcher.disconnect()
      setMobileBar({ pushed: false, collapsed: false })
    }
  }, [pushed, heading, active])
}
