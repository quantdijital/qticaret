import { CornerDownRight } from "lucide-react"
import { useId } from "react"
import { useTranslation } from "react-i18next"
import { areChoices, choiceOf } from "../choices"

interface FollowupChipsProps {
  questions: readonly string[]
  /** A turn is on its way: a question waits until it is answered. */
  disabled: boolean
  onAsk: (question: string) => void
}

const CHIP =
  "ai-chip inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1 text-left text-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50"

/**
 * The records a name fitted (adr/0093 Ek "Belirsiz adlar"), offered to
 * pick from: each its type, name and what tells it apart; a tap sends its
 * line as the person's message. Buttons in a labelled list, so a screen
 * reader hears the question and how many there are.
 */
function ChoiceButtons({
  lines,
  disabled,
  onAsk,
}: { lines: readonly string[] } & Omit<FollowupChipsProps, "questions">) {
  const { t } = useTranslation()
  const labelId = useId()
  return (
    <div className="flex flex-col gap-2" data-chat-choices="">
      <p id={labelId} className="text-sm leading-6 text-muted-foreground">
        {t("ai.chat.choices.label")}
      </p>
      <ul aria-labelledby={labelId} className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {lines.map((line) => {
          const choice = choiceOf(line)
          if (choice === null) {
            return null
          }
          return (
            <li key={line} className="max-w-full min-w-0">
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  onAsk(line)
                }}
                className="ai-chip flex w-full min-w-0 flex-col items-start gap-0.5 rounded-lg px-3 py-2 text-left text-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 sm:w-auto"
              >
                <span className="text-xs leading-5 text-muted-foreground">
                  {t(`ai.chat.choices.types.${choice.type}`)}
                </span>
                <span className="font-medium break-words">{choice.name}</span>
                {choice.detail === "" ? null : (
                  <span className="text-xs leading-5 break-words text-muted-foreground">
                    {choice.detail}
                  </span>
                )}
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/**
 * The questions the reply offers next (adr/0093 Ek 2026-12-03): up to
 * three, under the last reply only; a click sends the question as the
 * person's own message. Plain text the server gated; never a link. When
 * they are the records a name fitted, they are offered as choices.
 */
export function FollowupChips({ questions, disabled, onAsk }: FollowupChipsProps) {
  const { t } = useTranslation()
  if (questions.length === 0) {
    return null
  }
  if (areChoices(questions)) {
    return <ChoiceButtons lines={questions} disabled={disabled} onAsk={onAsk} />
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
            className={CHIP}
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
