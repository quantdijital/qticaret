import { ArrowUp, Loader2 } from "lucide-react"
import type { ComponentProps, KeyboardEvent } from "react"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Textarea } from "@qticaret/admin-ui/ui/textarea"

/*
 * The box to write in, adapted from AI Elements' PromptInput
 * (github.com/vercel/ai-elements, packages/elements/src/prompt-input.tsx):
 * one rounded frame holding a growing text area and a toolbar row under
 * it (the tools on the left, the send button on the right). No
 * attachments or model picker: only what the chat really does. The frame
 * is a quiet border: no glow, no ring or coloured edge on focus.
 */

export function PromptInput({
  onSubmit,
  className,
  frameClassName,
  children,
  ...props
}: Omit<ComponentProps<"form">, "onSubmit"> & {
  onSubmit: () => void
  frameClassName?: string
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
          "flex flex-col rounded-2xl border bg-muted/40 shadow-xs dark:bg-input/30",
          frameClassName
        )}
      >
        {children}
      </div>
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
        "max-h-52 min-h-11 resize-none rounded-none border-0 bg-transparent px-3.5 pt-3 pb-1 text-base leading-6 shadow-none focus-visible:ring-0 disabled:opacity-60 md:text-[15px] dark:bg-transparent",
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
      className={cn("flex items-center gap-2 px-2 pb-2", className)}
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
      className={cn("shrink-0 rounded-full max-md:size-11", className)}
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
