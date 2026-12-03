/**
 * How a fresh AI answer comes in (docs/18 §4.6, `theme/ai.css`): its words
 * by sentence, its cards after them, the whole within a couple of seconds
 * however long it is. Only the drawing waits: the words are in the page
 * (and read out) at once.
 */

/** The pause between two sentences of a short answer. */
export const REVEAL_STEP_MS = 90
/** A long answer is in by then: its sentences come closer together. */
export const REVEAL_TOTAL_MS = 1800

/**
 * A text cut after each sentence's end (`.`, `!`, `?`, `…` followed by a
 * space), the space kept with it; "1.250,00 TL" stays whole. Joined back,
 * the pieces are the text.
 */
export function sentences(text: string): string[] {
  return text.split(/(?<=[.!?…]\s+)(?=\S)/u).filter((piece) => piece !== "")
}

/** The pause between two of `slots` places, so the last starts by `REVEAL_TOTAL_MS`. */
export function revealStep(slots: number): number {
  if (slots <= 1) {
    return REVEAL_STEP_MS
  }
  return Math.min(REVEAL_STEP_MS, Math.round(REVEAL_TOTAL_MS / (slots - 1)))
}

/** The person asked for less motion: everything is drawn at once. */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
}
