import type { CSSProperties, ReactNode } from "react"
import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { AiSparkle } from "@qticaret/admin-ui/ui/ai-sparkle"
import { useCurrentUser } from "@/features/auth/api/me"
import { useCan } from "@/features/auth/api/staff"
import { insightsQuery } from "@/features/dashboard/api/insights"
import { hiddenThisWeek } from "@/features/dashboard/insights/dismissed"
import { Suggestion, Suggestions } from "../elements/suggestion"
import { isAskable } from "../questions"
import { useStartCards } from "./start-cards"
import { RecentChats, StartCards } from "./welcome-parts"

const EXAMPLES = ["sales", "top", "stock", "payments", "returns", "customers"] as const
// "schedule": a change planned for a later time and put back by itself (adr/0093 Ek "Planlı eylemler")
// "seo", "menu": the kinds of adr/0093 Ek 2026-12-06
const ACTION_EXAMPLES = ["draft", "raise", "seo", "menu", "schedule"] as const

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

const rise = (index: number) => ({ "--ai-i": index + 2 }) as CSSProperties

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
    <section className="flex flex-col gap-2">
      <h3 className="px-1 text-xs font-medium text-muted-foreground">
        {t("ai.chat.empty.prepare")}
      </h3>
      {/* A phone shows the first few, so the page opens without much scrolling */}
      <Suggestions
        role="group"
        aria-label={t("ai.chat.action.examplesLabel")}
        className="max-sm:[&>*:nth-child(n+4)]:hidden"
      >
        {ACTION_EXAMPLES.map((which, index) => (
          <Suggestion
            key={which}
            title={t("ai.chat.action.examplesHint")}
            className="ai-reveal-block"
            style={rise(from + index)}
            onClick={() => {
              onDraft(t(`ai.chat.action.examples.${which}`))
            }}
          >
            {t(`ai.chat.action.examples.${which}`)}
          </Suggestion>
        ))}
      </Suggestions>
    </section>
  )
}

/**
 * A new chat (as assistant-ui's welcome): the assistant's mark and a
 * greeting naming the person and the shop, the box right under it, then
 * four ways in made of the shop's own state ("Kargolanacak 12 sipariş"),
 * what the chat can prepare, and the last few chats.
 */
export function ChatEmpty({
  onAsk,
  onDraft,
  onOpen,
  shopName,
  composer,
}: {
  onAsk: (question: string) => void
  /** Puts words in the box without sending them. */
  onDraft?: (text: string) => void
  /** Opens a recent conversation; none: no recent list. */
  onOpen?: ((id: string) => void) | undefined
  /** The shop's own name, when it has one: the heading names it. */
  shopName?: string | undefined
  /** The box, standing in the welcome's middle. */
  composer?: ReactNode
}) {
  const { t } = useTranslation()
  const asks = useInsightQuestions()
  const cards = useStartCards(asks, EXAMPLES)
  const firstName = useCurrentUser()?.first_name?.trim() ?? ""
  // The cards rise in one after another, then all still
  return (
    <div
      className="mx-auto flex w-full max-w-[680px] flex-1 flex-col justify-center gap-6 px-4 py-8 md:px-6 md:py-10"
      style={{ "--ai-step": "60ms" } as CSSProperties}
    >
      <div className="flex flex-col items-start gap-3">
        <span
          aria-hidden="true"
          className="flex size-9 items-center justify-center rounded-full border bg-card"
        >
          <AiSparkle className="size-[18px]" />
        </span>
        <div className="flex flex-col gap-1">
          {firstName === "" ? null : (
            <p className="text-sm text-muted-foreground">
              {t("ai.chat.empty.hello", { name: firstName })}
            </p>
          )}
          <h2 className="text-2xl leading-8 font-semibold tracking-tight text-balance">
            {shopName === undefined
              ? t("ai.chat.greeting")
              : t("ai.chat.greetingShop", { shop: shopName })}
          </h2>
        </div>
      </div>
      {composer}
      <section className="flex flex-col gap-2">
        <h3 className="px-1 text-xs font-medium text-muted-foreground">
          {t("ai.chat.shop.label")}
        </h3>
        <StartCards cards={cards} label={t("ai.chat.examplesLabel")} onAsk={onAsk} />
      </section>
      {onDraft ? <ActionExamples onDraft={onDraft} from={cards.length} /> : null}
      {onOpen ? <RecentChats onOpen={onOpen} /> : null}
    </div>
  )
}
