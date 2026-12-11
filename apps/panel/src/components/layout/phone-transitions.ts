import { MOBILE_TABS, tabFor } from "./mobile-tabs"

const PHONE = "(max-width: 767px)"
const STILL = "(prefers-reduced-motion: reduce)"

const ROOTS = new Set<string>(MOBILE_TABS.map((tab) => tab.to))

const trim = (path: string) => (path.length > 1 ? path.replace(/\/$/, "") : path)

/** How deep a screen sits in its tab: a tab's own screen 0, then one per segment. */
export function depthOf(pathname: string): number {
  const path = trim(pathname)
  return ROOTS.has(path) ? 0 : path.split("/").filter(Boolean).length
}

const media = (query: string) =>
  typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia(query).matches
    : false

/**
 * The phone's slide between screens (spec §6): a deeper screen in the
 * same tab pushes in from the right, a shallower one pops back; another
 * tab, a filter in the address or a wider screen change without one.
 * Still with reduced motion. The router hands these to
 * `document.startViewTransition({ types })`; the slides are in
 * `styles/globals.css`.
 */
export function phoneTransition({
  fromLocation,
  toLocation,
  pathChanged,
}: {
  fromLocation?: { pathname: string } | undefined
  toLocation: { pathname: string }
  pathChanged: boolean
}): string[] | false {
  if (!fromLocation || !pathChanged || !media(PHONE) || media(STILL)) {
    return false
  }
  if (tabFor(trim(fromLocation.pathname)) !== tabFor(trim(toLocation.pathname))) {
    return false
  }
  const from = depthOf(fromLocation.pathname)
  const to = depthOf(toLocation.pathname)
  return to > from ? ["push"] : to < from ? ["pop"] : false
}

/** How far to pull (after the resistance) before letting go reloads. */
export const PULL_TRIGGER = 64
export const PULL_MAX = 96
// The finger moves twice as far as the indicator: the rubber band
const RESISTANCE = 0.5

/** The rubber band's reach for a finger's travel: half of it, never past the stop. */
export function pullReach(travel: number): number {
  return Math.max(0, Math.min(PULL_MAX, travel * RESISTANCE))
}
