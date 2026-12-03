import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { cn } from "@qticaret/admin-ui/lib/utils"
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
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-6 px-4 py-8">
      <div className="flex flex-col gap-1.5">
        <h2 className="text-[22px] leading-7 font-semibold">{t("ai.chat.greeting")}</h2>
        <p className="text-sm text-muted-foreground">{t("ai.chat.greetingText")}</p>
      </div>
      <div
        role="group"
        aria-label={t("ai.chat.examplesLabel")}
        className="grid gap-2 sm:grid-cols-2"
      >
        {questions.map((question) => (
          <button
            key={question}
            type="button"
            onClick={() => {
              onAsk(question)
            }}
            className={cn(
              "rounded-md border bg-background px-3 py-2.5 text-left text-sm leading-5",
              "transition-colors hover:bg-accent hover:text-accent-foreground",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            )}
          >
            {question}
          </button>
        ))}
      </div>
    </div>
  )
}
