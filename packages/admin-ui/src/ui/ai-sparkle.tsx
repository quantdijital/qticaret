import * as React from "react"
import { cn } from "../lib/utils"

export interface AiSparkleProps extends Omit<React.ComponentProps<"svg">, "children"> {
  /** AI is working: the stars breathe (still under reduced motion). */
  twinkle?: boolean
  /** `gradient`: the AI palette; `current`: the text's colour (on a filled button). */
  tone?: "gradient" | "current"
}

/**
 * The AI mark (docs/18 §4.6): a large and a small four-pointed star in the
 * AI palette, wherever AI made or will make something. It stands where a
 * lucide icon would (`size-4` by default, `[&_svg]` rules of a button
 * apply). Decorative: the button or the badge carries the words.
 */
export function AiSparkle({
  className,
  twinkle = false,
  tone = "gradient",
  ...props
}: AiSparkleProps) {
  // One gradient per mark: an id the URL reference can read (no colons)
  const id = `ai-sparkle-${React.useId().replace(/[^a-zA-Z0-9_-]/g, "")}`
  const paint = tone === "gradient" ? `url(#${id})` : "currentColor"
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      data-slot="ai-sparkle"
      data-twinkle={twinkle ? "" : undefined}
      className={cn("ai-sparkle size-4 shrink-0 overflow-visible", className)}
      {...props}
    >
      {tone === "gradient" ? (
        <defs>
          <linearGradient id={id} x1="2" y1="22" x2="22" y2="2" gradientUnits="userSpaceOnUse">
            <stop offset="0" style={{ stopColor: "var(--ai-1)" }} />
            <stop offset="0.5" style={{ stopColor: "var(--ai-2)" }} />
            <stop offset="1" style={{ stopColor: "var(--ai-3)" }} />
          </linearGradient>
        </defs>
      ) : null}
      <path
        data-star="main"
        fill={paint}
        d="M10 3.5C10.55 8.5 14.5 12.45 19.5 13C14.5 13.55 10.55 17.5 10 22.5C9.45 17.5 5.5 13.55 0.5 13C5.5 12.45 9.45 8.5 10 3.5Z"
      />
      <path
        data-star="small"
        fill={paint}
        d="M19 1C19.25 3.25 20.75 4.75 23 5C20.75 5.25 19.25 6.75 19 9C18.75 6.75 17.25 5.25 15 5C17.25 4.75 18.75 3.25 19 1Z"
      />
    </svg>
  )
}
