import type { ComponentProps, ReactNode } from "react"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { AiSparkle } from "@qticaret/admin-ui/ui/ai-sparkle"
import { Button } from "@qticaret/admin-ui/ui/button"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@qticaret/admin-ui/ui/tooltip"

/*
 * The chat's message parts, adapted from AI Elements' Message
 * (github.com/vercel/ai-elements, packages/elements/src/message.tsx):
 * the same anatomy (a row by its sender, its content, a toolbar under
 * it), mapped onto our own messages rather than the AI SDK's, and drawn
 * with the panel's tokens. The person's words sit in a soft bubble on
 * the right; a reply is plain prose across the column, no bubble, with a
 * tiny mark beside it (from a tablet up), as ChatGPT and Claude draw it.
 */

type From = "user" | "assistant"

export function Message({ from, className, ...props }: ComponentProps<"div"> & { from: From }) {
  return (
    <div
      data-slot="message"
      data-from={from}
      className={cn(
        "group/message flex w-full min-w-0 gap-3",
        from === "user" ? "justify-end" : "items-start",
        className
      )}
      {...props}
    />
  )
}

/** Who speaks a reply: the AI mark alone, small, at the reply's first line; no frame. */
export function AssistantMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-slot="assistant-mark"
      className={cn("mt-1 flex size-4 shrink-0 max-md:hidden", className)}
    >
      <AiSparkle className="size-4" />
    </span>
  )
}

/** A reply's body: its blocks one under another, the column's whole width. */
export function MessageContent({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="message-content"
      className={cn("flex min-w-0 flex-1 flex-col gap-3", className)}
      {...props}
    />
  )
}

/** The person's words: a soft bubble, plain text as typed. */
export function MessageBubble({ className, ...props }: ComponentProps<"p">) {
  return (
    <p
      data-slot="message-bubble"
      className={cn(
        "max-w-[80%] rounded-3xl bg-muted px-4 py-2.5 text-[15px] leading-6 break-words whitespace-pre-wrap",
        className
      )}
      {...props}
    />
  )
}

/**
 * The row of small buttons under a reply (AI Elements' MessageActions).
 * `autohide`: with a mouse it shows while the message is pointed at or
 * holds the keyboard (assistant-ui's autohide, every reply but the last);
 * a touch screen, which cannot point, always shows it.
 */
export function MessageToolbar({
  className,
  autohide = false,
  ...props
}: ComponentProps<"div"> & { autohide?: boolean }) {
  return (
    <div
      data-slot="message-toolbar"
      className={cn(
        "-ml-1.5 flex items-center gap-0.5 text-muted-foreground",
        autohide &&
          "transition-opacity duration-150 pointer-fine:opacity-0 pointer-fine:group-focus-within/message:opacity-100 pointer-fine:group-hover/message:opacity-100",
        className
      )}
      {...props}
    />
  )
}

/**
 * One button of the toolbar: an icon named by `label` (its accessible
 * name and its tooltip), as AI Elements' MessageAction does.
 */
export function MessageAction({
  label,
  children,
  className,
  ...props
}: Omit<ComponentProps<typeof Button>, "aria-label"> & { label: string; children: ReactNode }) {
  return (
    <TooltipProvider delayDuration={300}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            className={cn("size-7 text-muted-foreground hover:text-foreground", className)}
            {...props}
          >
            {children}
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom">{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}
