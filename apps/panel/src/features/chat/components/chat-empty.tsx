import { ArrowUpRight } from "lucide-react"
import type { CSSProperties } from "react"
import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { AiSparkle } from "@qticaret/admin-ui/ui/ai-sparkle"
import { useCurrentUser } from "@/features/auth/api/me"
import { insightsQuery } from "@/features/dashboard/api/insights"
import { hiddenThisWeek } from "@/features/dashboard/insights/dismissed"
import { isAskable } from "../questions"

const EXAMPLES = ["sales", "top", "stock", "payments", "returns", "customers"] as const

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

/**
 * A new chat: a short greeting and questions about the shop to start from
 * with a click; this week's insights lend theirs to the first two.
 */
export function ChatEmpty({ onAsk }: { onAsk: (question: string) => void }) {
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
            className={cn(
              "ai-chip ai-reveal-block group flex items-start gap-2 rounded-lg px-3 py-2.5 text-left text-sm leading-5",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            )}
          >
            <span className="flex-1">{question}</span>
            <ArrowUpRight
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
            />
          </button>
        ))}
      </div>
    </div>
  )
}
