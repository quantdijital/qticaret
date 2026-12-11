import type { ReactNode } from "react"
import { formatCount } from "../lib/format"
import { cn } from "../lib/utils"

/**
 * What going past the limit means: `cap`, the server refuses it (red past
 * it, amber from 90 % on); `guide`, a length shown elsewhere (search
 * results) that may be passed (amber past it).
 */
export type CounterLimit = "cap" | "guide"

/** How close a count is to its limit, as the counter's colour says it. */
export function counterTone(
  count: number,
  max: number,
  limit: CounterLimit = "cap"
): "calm" | "near" | "over" {
  if (count > max) {
    return limit === "cap" ? "over" : "near"
  }
  return limit === "cap" && count >= max * 0.9 ? "near" : "calm"
}

const TONES = {
  calm: "text-muted-foreground",
  near: "text-warning-text",
  over: "text-destructive-text",
} as const

/**
 * A field's character count, "84/160" (docs/18 §7.1): 12 px, tabular,
 * muted, amber or red as `counterTone` says. It is never set loose under a
 * field or at a card's foot: `CountedField` puts it inside the field's
 * frame, at its bottom right (the owner, 2026-12-11: "havada kalmış gibi").
 */
export function FieldCounter({
  count,
  max,
  limit = "cap",
  className,
}: {
  count: number
  max: number
  limit?: CounterLimit
  className?: string
}) {
  return (
    <span
      data-slot="field-counter"
      className={cn(
        "text-xs leading-4 tabular-nums select-none",
        TONES[counterTone(count, max, limit)],
        className
      )}
    >
      {formatCount(count)}/{formatCount(max)}
    </span>
  )
}

/**
 * An input or textarea with its counter inside its frame: bottom right in
 * a textarea (the text keeps a line free for it), at the right end of a
 * one-line input (the text stops short of it).
 */
export function CountedField({
  count,
  max,
  limit = "cap",
  beside = false,
  children,
  className,
}: {
  count: number
  max: number
  limit?: CounterLimit
  /** A button sits at the field's right end (a token menu): the counter stands left of it. */
  beside?: boolean
  /** The one input or textarea. */
  children: ReactNode
  className?: string
}) {
  return (
    <div
      data-slot="counted-field"
      className={cn(
        "group/counted relative min-w-0 [&_textarea]:pb-7",
        beside ? "[&_input]:pr-24" : "[&_input]:pr-16",
        className
      )}
    >
      {children}
      <FieldCounter
        count={count}
        max={max}
        limit={limit}
        className={cn(
          "pointer-events-none absolute top-1/2 -translate-y-1/2",
          beside ? "right-10" : "right-3",
          "group-has-[textarea]/counted:top-auto group-has-[textarea]/counted:bottom-2 group-has-[textarea]/counted:translate-y-0"
        )}
      />
    </div>
  )
}
