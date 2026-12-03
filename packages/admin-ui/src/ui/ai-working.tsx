import type * as React from "react"
import { cn } from "../lib/utils"
import { AiSparkle } from "./ai-sparkle"

/**
 * AI at work, in words (docs/18 §4.4): the AI mark breathing and a light
 * passing over what it is doing ("Düşünüyor…", "Öneri hazırlanıyor…"). The
 * caller decides whether it is a live region.
 */
export function AiWorking({ children, className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="ai-working"
      className={cn("inline-flex items-center gap-2 text-sm", className)}
      {...props}
    >
      <AiSparkle twinkle />
      <span className="ai-shimmer-text">{children}</span>
    </span>
  )
}

/** Where AI's words will be: `lines` muted bars a light in the palette passes over. */
export function AiSkeletonLines({ lines = 2, className }: { lines?: number; className?: string }) {
  return (
    <span aria-hidden="true" className={cn("flex flex-col gap-2", className)}>
      {Array.from({ length: lines }, (_, index) => (
        <span
          key={index}
          className={cn(
            "ai-skeleton block h-4 rounded-md",
            index === lines - 1 && lines > 1 ? "w-4/5" : "w-full"
          )}
        />
      ))}
    </span>
  )
}
