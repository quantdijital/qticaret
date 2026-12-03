import { CornerDownRight } from "lucide-react"
import { useTranslation } from "react-i18next"

interface FollowupChipsProps {
  questions: readonly string[]
  /** A turn is on its way: a question waits until it is answered. */
  disabled: boolean
  onAsk: (question: string) => void
}

/**
 * The questions the reply offers next (adr/0093 Ek 2026-12-03): up to
 * three, under the last reply only; a click sends the question as the
 * person's own message. Plain text the server gated; never a link.
 */
export function FollowupChips({ questions, disabled, onAsk }: FollowupChipsProps) {
  const { t } = useTranslation()
  if (questions.length === 0) {
    return null
  }
  return (
    <ul aria-label={t("ai.chat.followups")} className="flex flex-wrap gap-2">
      {questions.map((question) => (
        <li key={question} className="max-w-full">
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              onAsk(question)
            }}
            className="inline-flex max-w-full items-center gap-1.5 rounded-md border bg-background px-2.5 py-1 text-left text-sm text-foreground transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50"
          >
            <CornerDownRight
              aria-hidden="true"
              className="size-3.5 shrink-0 text-muted-foreground"
            />
            <span className="break-words">{question}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}
