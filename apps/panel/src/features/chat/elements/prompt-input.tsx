import { ArrowUp, Loader2 } from "lucide-react"
import type { ComponentProps, KeyboardEvent, ReactNode } from "react"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Textarea } from "@qticaret/admin-ui/ui/textarea"

/*
 * The box to write in, adapted from AI Elements' PromptInput
 * (github.com/vercel/ai-elements, packages/elements/src/prompt-input.tsx):
 * one large rounded box holding a growing text area and a row under it
 * (what is going on at its start, the microphone and send at its end), as
 * ChatGPT's and Claude's boxes stand. No attachments or model picker: only
 * what the chat really does. A hairline and a faint shadow lift it off the
 * page: no glow, no ring or coloured edge on focus.
 */

export function PromptInput({
  onSubmit,
  className,
  frameClassName,
  below,
  children,
  ...props
}: Omit<ComponentProps<"form">, "onSubmit"> & {
  onSubmit: () => void
  frameClassName?: string
  /** A small quiet line under the box (the credits left). */
  below?: ReactNode
}) {
  return (
    <form
      data-slot="prompt-input"
      className={cn("flex w-full shrink-0 flex-col gap-1.5", className)}
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit()
      }}
      {...props}
    >
      <div
        data-slot="prompt-input-frame"
        className={cn(
          "flex flex-col rounded-3xl border bg-background shadow-sm dark:bg-input/30",
          frameClassName
        )}
      >
        {children}
      </div>
      {below}
    </form>
  )
}

/**
 * The text area: grows with its words up to a limit, no border of its own
 * and no ring (the frame is the field). Enter sends, Shift+Enter breaks
 * the line, an IME's composition is left alone.
 */
export function PromptInputTextarea({
  onSend,
  className,
  onKeyDown,
  ...props
}: ComponentProps<typeof Textarea> & { onSend: () => void }) {
  return (
    <Textarea
      // placeholder-exempt: a wrapper; each caller passes its own placeholder
      data-slot="prompt-input-textarea"
      rows={1}
      className={cn(
        "max-h-52 min-h-12 resize-none rounded-none border-0 bg-transparent px-4 pt-3.5 pb-1 text-base leading-6 shadow-none focus-visible:ring-0 disabled:opacity-60 md:text-[15px] dark:bg-transparent",
        className
      )}
      onKeyDown={(event: KeyboardEvent<HTMLTextAreaElement>) => {
        onKeyDown?.(event)
        if (event.defaultPrevented) {
          return
        }
        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
          event.preventDefault()
          onSend()
        }
      }}
      {...props}
    />
  )
}

/** The toolbar row under the words. */
export function PromptInputFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="prompt-input-footer"
      className={cn("flex items-center gap-1.5 px-2.5 pb-2.5", className)}
      {...props}
    />
  )
}

/** The tools at the row's start: small chips and quiet text. */
export function PromptInputTools({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="prompt-input-tools"
      className={cn(
        "flex min-w-0 flex-1 items-center gap-1 text-xs text-muted-foreground",
        className
      )}
      {...props}
    />
  )
}

/**
 * The send button: an arrow, a turning mark while a turn is on its way
 * (`waiting`; our turns cannot be stopped midway, so there is no stop).
 */
export function PromptInputSubmit({
  waiting,
  label,
  className,
  ...props
}: Omit<ComponentProps<typeof Button>, "type"> & { waiting: boolean; label: string }) {
  return (
    <Button
      type="submit"
      size="icon-sm"
      aria-label={label}
      data-slot="prompt-input-submit"
      className={cn("size-8 shrink-0 rounded-full max-md:size-11", className)}
      {...props}
    >
      {waiting ? (
        <Loader2 aria-hidden="true" className="animate-spin" />
      ) : (
        <ArrowUp aria-hidden="true" />
      )}
    </Button>
  )
}
