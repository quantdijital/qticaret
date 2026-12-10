import { ArrowUpRight, PencilLine } from "lucide-react"
import type { CSSProperties } from "react"
import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { AiSparkle } from "@qticaret/admin-ui/ui/ai-sparkle"
import { useCurrentUser } from "@/features/auth/api/me"
import { useCan } from "@/features/auth/api/staff"
import { insightsQuery } from "@/features/dashboard/api/insights"
import { hiddenThisWeek } from "@/features/dashboard/insights/dismissed"
import { isAskable } from "../questions"

const EXAMPLES = ["sales", "top", "stock", "payments", "returns", "customers"] as const
// "schedule": a change planned for a later time and put back by itself (adr/0093 Ek "Planlı eylemler")
// "seo", "menu": the kinds of adr/0093 Ek 2026-12-06 (the long "schedule" closes the grid)
const ACTION_EXAMPLES = ["draft", "raise", "seo", "menu", "schedule"] as const

// The shop's own questions this week (dashboard "Öne çıkanlar") take the first places
const FROM_INSIGHTS = 2

/** The questions of this week's insights not hidden here, at most FROM_INSIGHTS, each once. */
function useInsightQuestions(): string[] {
  const { data } = useQuery(insightsQuery())
  const userId = useCurrentUser()?.id
  const hidden = userId === undefined ? new Set<string>() : hiddenThisWeek(userId)
  const keys = (data?.insights ?? [])
    .filter((insight) => !hidden.has(insight.key))
    .map((insight) => insight.question_key)
    .filter(isAskable)
  return [...new Set(keys)].slice(0, FROM_INSIGHTS)
}

const CHIP = cn(
  "ai-chip ai-reveal-block group flex items-start gap-2 rounded-lg px-3 py-2.5 text-left text-sm leading-5",
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
)

/**
 * What the chat can change, for a role that may change the catalogue:
 * a click puts the words in the box to finish ("Bir kategorideki" → the
 * category's name) and nothing is sent; the change itself waits on a
 * card's Onayla.
 */
function ActionExamples({ onDraft, from }: { onDraft: (text: string) => void; from: number }) {
  const { t } = useTranslation()
  const can = useCan("catalog")
  if (!can) {
    return null
  }
  return (
    <div className="flex flex-col gap-2">
      <div
        role="group"
        aria-label={t("ai.chat.action.examplesLabel")}
        className="grid gap-2 sm:grid-cols-2"
      >
        {ACTION_EXAMPLES.map((which, index) => (
          <button
            key={which}
            type="button"
            onClick={() => {
              onDraft(t(`ai.chat.action.examples.${which}`))
            }}
            style={{ "--ai-i": from + index + 2 } as CSSProperties}
            // An odd last one spans the row, so the grid closes even
            className={cn(
              CHIP,
              index === ACTION_EXAMPLES.length - 1 &&
                ACTION_EXAMPLES.length % 2 === 1 &&
                "sm:col-span-2"
            )}
          >
            <PencilLine aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ai-text" />
            <span className="flex-1">{t(`ai.chat.action.examples.${which}`)}</span>
          </button>
        ))}
      </div>
      <p className="text-xs leading-5 text-muted-foreground">{t("ai.chat.action.examplesHint")}</p>
    </div>
  )
}

/**
 * A new chat: a short greeting and questions about the shop to start from
 * with a click; this week's insights lend theirs to the first two. Below
 * them, for a role that can change things, what the chat can prepare.
 */
export function ChatEmpty({
  onAsk,
  onDraft,
}: {
  onAsk: (question: string) => void
  /** Puts words in the box without sending them. */
  onDraft?: (text: string) => void
}) {
  const { t } = useTranslation()
  const asks = useInsightQuestions()
  const questions = [
    ...asks.map((key) => t(`ai.chat.asks.${key}`)),
    ...EXAMPLES.slice(asks.length).map((which) => t(`ai.chat.examples.${which}`)),
  ]
  // The AI's greeting (docs/18 §4.4): its mark on a soft orb that turns as the page opens, the
  // words in its palette, the questions rising in one after another, then all still
  return (
    <div
      className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-7 px-4 py-8"
      style={{ "--ai-step": "70ms" } as CSSProperties}
    >
      <div className="flex flex-col items-start gap-4">
        <div className="ai-orb size-12">
          <AiSparkle className="size-6" />
        </div>
        <div className="flex flex-col gap-1.5">
          <h2 className="ai-gradient-text w-fit text-[26px] leading-8 font-semibold tracking-tight">
            {t("ai.chat.greeting")}
          </h2>
          <p className="text-sm text-muted-foreground">{t("ai.chat.greetingText")}</p>
        </div>
      </div>
      <div
        role="group"
        aria-label={t("ai.chat.examplesLabel")}
        className="grid gap-2 sm:grid-cols-2"
      >
        {questions.map((question, index) => (
          <button
            key={question}
            type="button"
            onClick={() => {
              onAsk(question)
            }}
            style={{ "--ai-i": index + 2 } as CSSProperties}
            className={CHIP}
          >
            <span className="flex-1">{question}</span>
            <ArrowUpRight
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
            />
          </button>
        ))}
      </div>
      {onDraft ? <ActionExamples onDraft={onDraft} from={questions.length} /> : null}
    </div>
  )
}
