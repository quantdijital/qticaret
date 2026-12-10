import type { CSSProperties, ReactNode } from "react"
import { revealStep, sentences } from "@qticaret/admin-ui/lib/ai-reveal"
import type { Block } from "../api/types"
import { textParts } from "./text-parts"

/**
 * A fresh reply coming in (docs/18 §4.4): its places in reading order, one
 * per sentence or bullet line, a card as two; what follows the reply (its
 * actions, its questions) after the last.
 */

/**
 * Hands out the reveal's places in reading order; none: drawn at once.
 * Called within one render only (plain functions, not components), so the
 * places stay in order whatever React renders twice.
 */
export type RevealSlot = (() => number) | undefined

/** A card (a table, a chart, the screens) rises in as one place, a little after the words. */
const CARD_SLOTS = 2

/** The `--ai-i` of a place. */
export const placeStyle = (at: number) => ({ "--ai-i": at }) as CSSProperties

/** The reveal's pause on a reply: the sentences and cards inside read it. */
export const stepStyle = (step: number) => ({ "--ai-step": `${String(step)}ms` }) as CSSProperties

/** Words as they come in: each sentence its own place (`ai-reveal-seg`). */
export function revealWords(text: string, slot: RevealSlot): ReactNode {
  if (!slot) {
    return text
  }
  return sentences(text).map((piece, index) => (
    <span key={index} className="ai-reveal-seg" style={placeStyle(slot())}>
      {piece}
    </span>
  ))
}

/** How many places a reply's words take: one per sentence, one per bullet line. */
export function textSlots(text: string): number {
  return textParts(text).reduce(
    (sum, part) =>
      sum +
      (part.kind === "list"
        ? part.items.length
        : part.lines.flat().reduce((words, each) => words + sentences(each.text).length, 0)),
    0
  )
}

/** Where each block of a fresh reply starts, how many places the whole takes, and the pause. */
export function replyPlan(blocks: readonly Block[]): {
  starts: number[]
  total: number
  step: number
} {
  const starts: number[] = []
  let total = 0
  for (const block of blocks) {
    starts.push(total)
    total += block.type === "text" ? textSlots(block.text) : CARD_SLOTS
  }
  return { starts, total, step: revealStep(total) }
}
