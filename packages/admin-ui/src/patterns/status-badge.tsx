import type { ReactNode } from "react"
import { cn } from "../lib/utils"

export type StatusTone = "neutral" | "info" | "success" | "warning" | "danger"

const DOTS: Record<StatusTone, string> = {
  neutral: "before:bg-muted-foreground",
  info: "before:bg-info",
  success: "before:bg-success",
  warning: "before:bg-warning",
  danger: "before:bg-destructive",
}

/**
 * A state in words with a dot (docs/18 §7): the colour supports the label,
 * never replaces it. An outlined pill since the 2026-12 look: the 6 px dot
 * carries the colour, the words stay in the text's own tone.
 */
export function StatusBadge({ tone, children }: { tone: StatusTone; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-full bg-card pr-2 pl-[7px] text-xs font-medium whitespace-nowrap text-foreground/85 ring-1 ring-border",
        "before:size-1.5 before:shrink-0 before:rounded-full before:content-['']",
        DOTS[tone]
      )}
    >
      {children}
    </span>
  )
}
