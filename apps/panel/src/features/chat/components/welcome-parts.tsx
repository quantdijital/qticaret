import { useInfiniteQuery } from "@tanstack/react-query"
import { ChevronRight, MessageSquare } from "lucide-react"
import type { CSSProperties } from "react"
import { useTranslation } from "react-i18next"
import { formatBucket } from "@qticaret/admin-ui/lib/format"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { conversationsQuery, loadedConversations } from "../api/queries"
import type { StartCard } from "./start-cards"

const rise = (index: number) => ({ "--ai-i": index + 2 }) as CSSProperties

/**
 * The start cards in two columns of equal height: the icon plain in the
 * text's muted colour (no tile), the state in weight, the question it
 * asks under it. A click sends the question.
 */
export function StartCards({
  cards,
  label,
  onAsk,
}: {
  cards: readonly StartCard[]
  label: string
  onAsk: (question: string) => void
}) {
  return (
    <div role="group" aria-label={label} className="grid auto-rows-fr grid-cols-2 gap-2">
      {cards.map((card, index) => (
        <button
          key={card.key}
          type="button"
          data-slot="start-card"
          style={rise(index)}
          onClick={() => {
            onAsk(card.question)
          }}
          className={cn(
            "ai-reveal-block group/card flex min-w-0 items-start gap-3 rounded-xl border bg-card px-3.5 py-3 text-left transition-colors hover:bg-accent",
            "outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          )}
        >
          <card.Icon
            aria-hidden="true"
            className="mt-0.5 size-[18px] shrink-0 text-muted-foreground transition-colors group-hover/card:text-foreground"
            strokeWidth={1.75}
          />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-sm leading-5 font-medium text-foreground">{card.title}</span>
            {card.question === card.title ? null : (
              <span className="line-clamp-2 text-[13px] leading-[18px] text-muted-foreground max-sm:hidden">
                {card.question}
              </span>
            )}
          </span>
        </button>
      ))}
    </div>
  )
}

/** Recent chats a new chat lists under it. */
const RECENT = 3

/** The last few conversations, a row each, as a way back into one. */
export function RecentChats({ onOpen }: { onOpen: (id: string) => void }) {
  const { t } = useTranslation()
  const listed = useInfiniteQuery(conversationsQuery())
  const recent = loadedConversations(listed.data).slice(0, RECENT)
  if (recent.length === 0) {
    return null
  }
  return (
    <section aria-label={t("ai.chat.recent.title")} className="flex flex-col gap-1.5">
      <h3 className="px-1 text-xs font-medium text-muted-foreground">
        {t("ai.chat.recent.title")}
      </h3>
      <ul className="flex flex-col">
        {recent.map((conversation) => (
          <li key={conversation.id}>
            <button
              type="button"
              onClick={() => {
                onOpen(conversation.id)
              }}
              className="group/row flex h-10 w-full items-center gap-3 rounded-lg px-2 text-left text-sm transition-colors outline-none hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
            >
              <MessageSquare
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground"
                strokeWidth={1.75}
              />
              <span className="min-w-0 flex-1 truncate">{conversation.title}</span>
              <time
                dateTime={conversation.updated_at}
                className="shrink-0 text-xs text-muted-foreground tabular-nums"
              >
                {formatBucket(conversation.updated_at, "day")}
              </time>
              <ChevronRight
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover/row:translate-x-0.5"
              />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
