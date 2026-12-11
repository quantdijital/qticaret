import { Check, ChevronDown, Loader2 } from "lucide-react"
import { useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { cn } from "@qticaret/admin-ui/lib/utils"

/*
 * "What it did", adapted from AI Elements' ChainOfThought and Reasoning
 * (github.com/vercel/ai-elements, packages/elements/src/chain-of-thought.tsx,
 * reasoning.tsx): a header that says what is going on, and the steps
 * under it, open while the turn runs and folded once it has landed. The
 * words are the server's step labels, never the model's thoughts.
 */

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"

function StepList({ steps, id }: { steps: readonly string[]; id?: string }) {
  const { t } = useTranslation()
  return (
    <ul id={id} aria-label={t("ai.chat.stepsDone")} className="flex flex-col gap-1.5 text-[13px]">
      {steps.map((label) => (
        <li key={label} className="flex items-center gap-2 text-muted-foreground">
          <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-success-soft">
            <Check aria-hidden="true" className="size-3 text-success-text" />
          </span>
          {label}
        </li>
      ))}
    </ul>
  )
}

/**
 * A turn on its way: the steps done so far, then the one going on with
 * a small turning mark.
 */
export function ChainOfThoughtLive({
  steps,
  current,
}: {
  steps: readonly string[]
  current: string
}) {
  return (
    <div data-slot="chain-of-thought" data-live="" className="flex flex-col gap-2 pt-1">
      {steps.length > 0 ? <StepList steps={steps} /> : null}
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
        {/* A new step's words blur in over the last one's */}
        <span key={current} className="ai-reveal-seg">
          {current}
        </span>
      </p>
    </div>
  )
}

/** A landed reply's steps: one quiet line that opens to the list. */
export function ChainOfThought({ steps }: { steps: readonly string[] }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const listId = useId()
  if (steps.length === 0) {
    return null
  }
  return (
    <div data-slot="chain-of-thought" className="flex flex-col gap-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => {
          setOpen((now) => !now)
        }}
        className={cn(
          "-ml-1 flex w-fit items-center gap-1.5 rounded-md px-1 py-0.5 text-[13px] text-muted-foreground transition-colors hover:text-foreground",
          FOCUS
        )}
      >
        <Check aria-hidden="true" className="size-3.5 text-success-text" />
        {t("ai.chat.steps.summary", { count: steps.length })}
        <ChevronDown
          aria-hidden="true"
          className={cn("size-3.5 transition-transform", open && "rotate-180")}
        />
      </button>
      {open ? <StepList id={listId} steps={steps} /> : null}
    </div>
  )
}
