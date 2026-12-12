import type { CSSProperties, ReactNode } from "react"
import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { useCurrentUser } from "@/features/auth/api/me"
import { insightsQuery } from "@/features/dashboard/api/insights"
import { hiddenThisWeek } from "@/features/dashboard/insights/dismissed"
import { Suggestion, Suggestions } from "../elements/suggestion"
import { isAskable } from "../questions"
import { inShop, useStartChips } from "./start-cards"

const EXAMPLES = ["sales", "top", "stock", "payments", "returns", "customers"] as const

// The shop's own questions this week (dashboard "Öne çıkanlar") take places after its counts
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

const rise = (index: number) => ({ "--ai-i": index + 1 }) as CSSProperties

/**
 * A new chat, as ChatGPT and Claude open one: a single greeting line in
 * the middle naming the shop ("Atölye Bıçak'ta bugün ne yapalım?"), the
 * box under it, and at most four small chips made of the shop's own state
 * ("12 sipariş kargo bekliyor") that ask their question on a click.
 */
export function ChatEmpty({
  onAsk,
  shopName,
  composer,
}: {
  onAsk: (question: string) => void
  /** The shop's own name, when it has one: the greeting names it. */
  shopName?: string | undefined
  /** The box, standing under the greeting (a wide screen); none: it stays at the foot. */
  composer?: ReactNode
}) {
  const { t, i18n } = useTranslation()
  const asks = useInsightQuestions()
  const chips = useStartChips(asks, EXAMPLES)
  const at =
    shopName === undefined ? null : i18n.language.startsWith("tr") ? inShop(shopName) : shopName
  return (
    <div
      className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-6 px-4 pt-8 pb-[12vh] md:px-6"
      style={{ "--ai-step": "60ms" } as CSSProperties}
    >
      <h2 className="text-center text-2xl leading-9 font-medium tracking-tight text-balance md:text-[28px]">
        {at === null ? t("ai.chat.greeting") : t("ai.chat.greetingShop", { at, shop: shopName })}
      </h2>
      {composer}
      {chips.length > 0 ? (
        <Suggestions
          role="group"
          aria-label={t("ai.chat.examplesLabel")}
          className="justify-center"
        >
          {chips.map(({ key, Icon, label, question }, index) => (
            <Suggestion
              key={key}
              title={question}
              icon={<Icon aria-hidden="true" className="size-3.5 shrink-0" />}
              className="ai-reveal-block rounded-full text-muted-foreground hover:text-foreground"
              style={rise(index)}
              onClick={() => {
                onAsk(question)
              }}
            >
              {label}
            </Suggestion>
          ))}
        </Suggestions>
      ) : null}
    </div>
  )
}
