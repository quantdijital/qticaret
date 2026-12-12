import type { CSSProperties, ReactNode } from "react"
import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { AiSparkle } from "@qticaret/admin-ui/ui/ai-sparkle"
import { useCurrentUser } from "@/features/auth/api/me"
import { insightsQuery } from "@/features/dashboard/api/insights"
import { hiddenThisWeek } from "@/features/dashboard/insights/dismissed"
import { Suggestion, Suggestions } from "../elements/suggestion"
import { isAskable } from "../questions"
import { inShop, useStartChips } from "./start-cards"
import { TodayLine, WelcomeLists } from "./welcome-extras"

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
 * A new chat, restrained but not bare: the assistant's small mark and a
 * greeting naming the shop ("Atölye Bıçak'ta bugün ne yapalım?"), today's
 * numbers in one muted line, the box, at most four chips made of the
 * shop's open work, then two plain lists (the last chats, things to try).
 * The group sits a little above the middle.
 */
export function ChatEmpty({
  onAsk,
  onDraft,
  onOpen,
  shopName,
  composer,
}: {
  onAsk: (question: string) => void
  /** Puts words in the box without sending them (a change to finish). */
  onDraft: (text: string) => void
  /** Opens a recent conversation. */
  onOpen?: ((id: string) => void) | undefined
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
      className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-5 px-4 pt-8 pb-[10vh] md:px-6"
      style={{ "--ai-step": "60ms" } as CSSProperties}
    >
      {/* The light stands behind the box; with none here (a phone), behind the greeting */}
      <div
        className="flex flex-col items-center gap-2"
        data-ai-light-anchor={composer ? undefined : ""}
      >
        <h2 className="flex items-center gap-2.5 text-center text-2xl leading-9 font-medium tracking-tight text-balance md:text-[28px]">
          <AiSparkle aria-hidden="true" className="size-5 shrink-0 max-sm:hidden" />
          {at === null ? t("ai.chat.greeting") : t("ai.chat.greetingShop", { at, shop: shopName })}
        </h2>
        <TodayLine />
      </div>
      {composer ? <div data-ai-light-anchor="">{composer}</div> : null}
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
      <WelcomeLists onOpen={onOpen} onAsk={onAsk} onDraft={onDraft} className="mt-4" />
    </div>
  )
}
