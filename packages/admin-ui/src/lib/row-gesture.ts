/**
 * A phone row's finger rules (spec §5), kept apart from the drawing so
 * they can be tested: a long press picks, a sideways drag shows the row's
 * actions, an up-or-down drag is the page's scroll and never ours.
 */

/** Holding a row this long starts picking (spec §5). */
export const LONG_PRESS_MS = 500

/** How far a finger moves before it counts as a drag, not a press. */
export const SLOP_PX = 8

/** Each action's width behind a row: more than a finger's 44 px. */
export const SWIPE_ACTION_PX = 76

/** Past the actions the row follows the finger at a quarter of its travel. */
const OVERSHOOT = 0.25

export type Axis = "x" | "y"

/**
 * Which way a drag goes once it has gone past the slop; none before.
 * Sideways only when clearly more sideways than down: a slanted scroll
 * stays a scroll.
 */
export function lockAxis(dx: number, dy: number): Axis | null {
  const ax = Math.abs(dx)
  const ay = Math.abs(dy)
  if (Math.max(ax, ay) < SLOP_PX) {
    return null
  }
  return ax > ay * 1.5 ? "x" : "y"
}

/**
 * Where the row stands for a sideways drag of `dx` from `from` (0 shut,
 * minus the actions' width open): only leftwards, rubber past the end.
 */
export function swipeOffset(from: number, dx: number, width: number): number {
  const raw = from + dx
  if (raw >= 0) {
    return 0
  }
  if (raw < -width) {
    return -width + (raw + width) * OVERSHOOT
  }
  return raw
}

/** Where the row settles when let go: open past half its actions, else shut. */
export function settleOffset(offset: number, width: number): number {
  return width > 0 && offset < -width / 2 ? -width : 0
}

/** Whether a long press has held: still, and long enough. */
export function isLongPress(heldMs: number, moved: number): boolean {
  return heldMs >= LONG_PRESS_MS && moved < SLOP_PX
}
