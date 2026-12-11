import type { ComponentProps, ReactNode } from "react"
import { cn } from "@qticaret/admin-ui/lib/utils"

/*
 * Questions offered to click, adapted from AI Elements' Suggestions
 * (github.com/vercel/ai-elements, packages/elements/src/suggestion.tsx):
 * quiet bordered buttons that wrap (no sideways scroll bar in a panel);
 * no gradient edge, no glow.
 */

export function Suggestions({ className, ...props }: ComponentProps<"div">) {
  return (
    <div data-slot="suggestions" className={cn("flex flex-wrap gap-2", className)} {...props} />
  )
}

export function Suggestion({
  icon,
  className,
  children,
  ...props
}: Omit<ComponentProps<"button">, "type"> & { icon?: ReactNode }) {
  return (
    <button
      type="button"
      data-slot="suggestion"
      className={cn(
        "inline-flex max-w-full items-center gap-2 rounded-lg border bg-background px-3 py-1.5 text-left text-sm leading-5 text-foreground transition-colors hover:bg-accent",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50",
        className
      )}
      {...props}
    >
      {icon}
      <span className="min-w-0 break-words">{children}</span>
    </button>
  )
}
