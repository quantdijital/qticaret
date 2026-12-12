/*
 * A phone screen's place in its tab and the pull to refresh's reach. Moving
 * between screens is instant, on a phone too (the owner, 2026-12-12: no slide
 * from the right or left): there is no view transition (docs/18 §2).
 */
import { MOBILE_TABS } from "./mobile-tabs"

const ROOTS = new Set<string>(MOBILE_TABS.map((tab) => tab.to))

const trim = (path: string) => (path.length > 1 ? path.replace(/\/$/, "") : path)

/** How deep a screen sits in its tab: a tab's own screen 0, then one per segment. */
export function depthOf(pathname: string): number {
  const path = trim(pathname)
  return ROOTS.has(path) ? 0 : path.split("/").filter(Boolean).length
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
