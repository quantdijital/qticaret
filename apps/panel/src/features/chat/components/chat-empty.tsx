import type { CSSProperties, ReactNode } from "react"
import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { useCurrentUser } from "@/features/auth/api/me"
import { useCan } from "@/features/auth/api/staff"
import { insightsQuery } from "@/features/dashboard/api/insights"
import { hiddenThisWeek } from "@/features/dashboard/insights/dismissed"
import { Suggestion, Suggestions } from "../elements/suggestion"
import { isAskable } from "../questions"

const EXAMPLES = ["sales", "top", "stock", "payments", "returns", "customers"] as const
// "schedule": a change planned for a later time and put back by itself (adr/0093 Ek "Planlı eylemler")
// "seo", "menu": the kinds of adr/0093 Ek 2026-12-06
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

/** A group of pills under its short heading; each pill rises in after the one before. */
function Group({
  label,
  heading,
  children,
}: {
  label: string
  heading: string
  children: ReactNode
}) {
  return (
    <section className="flex flex-col gap-2.5">
      <h3 className="text-xs font-medium text-muted-foreground">{heading}</h3>
      {/* A phone shows the first few, so the page opens without scrolling */}
      <Suggestions role="group" aria-label={label} className="max-sm:[&>*:nth-child(n+4)]:hidden">
        {children}
      </Suggestions>
    </section>
  )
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
    <Group label={t("ai.chat.action.examplesLabel")} heading={t("ai.chat.empty.prepare")}>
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
    </Group>
  )
}

/**
 * A new chat: a plain greeting (the person's name, the shop's), then
 * questions about the shop to start from with a click; this week's
 * insights lend theirs to the first two. Below them, for a role that can
 * change things, what the chat can prepare.
 */
export function ChatEmpty({
  onAsk,
  onDraft,
  shopName,
}: {
  onAsk: (question: string) => void
  /** Puts words in the box without sending them. */
  onDraft?: (text: string) => void
  /** The shop's own name, when it has one: the heading names it. */
  shopName?: string | undefined
}) {
  const { t } = useTranslation()
  const asks = useInsightQuestions()
  const firstName = useCurrentUser()?.first_name?.trim() ?? ""
  const questions = [
    ...asks.map((key) => t(`ai.chat.asks.${key}`)),
    ...EXAMPLES.slice(asks.length).map((which) => t(`ai.chat.examples.${which}`)),
  ]
  // The questions rise in one after another, then all still
  return (
    <div
      className="mx-auto flex w-full max-w-[680px] flex-1 flex-col justify-center gap-8 px-4 py-10 md:px-6"
      style={{ "--ai-step": "60ms" } as CSSProperties}
    >
      <div className="flex flex-col">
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
      <div className="flex flex-col gap-6">
        <Group label={t("ai.chat.examplesLabel")} heading={t("ai.chat.empty.ask")}>
          {questions.map((question, index) => (
            <Suggestion
              key={question}
              className="ai-reveal-block"
              style={rise(index)}
              onClick={() => {
                onAsk(question)
              }}
            >
              {question}
            </Suggestion>
          ))}
        </Group>
        {onDraft ? <ActionExamples onDraft={onDraft} from={questions.length} /> : null}
      </div>
    </div>
  )
}
