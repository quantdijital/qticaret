import { useInfiniteQuery, useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { formatCount, formatRelative } from "@qticaret/admin-ui/lib/format"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { overviewQuery } from "@/features/dashboard/api/overview"
import { pendingQuery } from "@/features/dashboard/api/pending"
import { conversationsQuery, loadedConversations } from "../api/queries"

/*
 * The quiet parts of a new chat around the box: today's numbers in one
 * muted line, and two plain lists under the chips (the last chats, and a
 * few things to try). Rows of text, no cards.
 */

/** Whole lira: "₺4.250", as a person says a day's takings. */
const wholeMoney = (amount: string, currency: string) =>
  new Intl.NumberFormat("tr-TR", {
    style: "currency",
    currency: currency.toUpperCase(),
    maximumFractionDigits: 0,
  }).format(Number(amount))

/**
 * "Bugün 3 sipariş · ₺4.250 ciro · 2 iade talebi bekliyor": today's own
 * counts, each part only when it is not zero; nothing when all are, or
 * when this role may not read them.
 */
export function TodayLine() {
  const { t } = useTranslation()
  const today = useQuery({ ...overviewQuery("today"), retry: false }).data
  const pending = useQuery({ ...pendingQuery(), retry: false }).data
  const orders = today?.totals.orders.current ?? 0
  const sales = Number(today?.totals.sales.current ?? 0)
  const returns = pending?.open_returns ?? 0
  const parts = [
    orders > 0
      ? t("ai.chat.today.orders", { count: orders, formatted: formatCount(orders) })
      : null,
    sales > 0 && today
      ? t("ai.chat.today.sales", { amount: wholeMoney(String(sales), today.currency_code) })
      : null,
    returns > 0
      ? t("ai.chat.today.returns", { count: returns, formatted: formatCount(returns) })
      : null,
  ].filter((part): part is string => part !== null)
  if (parts.length === 0) {
    return null
  }
  return (
    <p className="text-center text-sm text-muted-foreground">
      {t("ai.chat.today.lead")} {parts.join(" · ")}
    </p>
  )
}

const ROW =
  "flex h-9 w-full min-w-0 items-center gap-3 rounded-md px-2 text-left text-sm transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"

function ListHead({ children }: { children: string }) {
  return <h3 className="px-2 pb-1 text-xs font-medium text-muted-foreground">{children}</h3>
}

/** The last three conversations: title and when, a click opens one. */
function RecentChats({ onOpen }: { onOpen: (id: string) => void }) {
  const { t } = useTranslation()
  const listed = useInfiniteQuery(conversationsQuery())
  const recent = loadedConversations(listed.data).slice(0, 3)
  if (recent.length === 0) {
    return null
  }
  return (
    <section aria-label={t("ai.chat.recent")} className="flex min-w-0 flex-col">
      <ListHead>{t("ai.chat.recent")}</ListHead>
      <ul>
        {recent.map((conversation) => (
          <li key={conversation.id}>
            <button
              type="button"
              className={ROW}
              onClick={() => {
                onOpen(conversation.id)
              }}
            >
              <span className="min-w-0 flex-1 truncate">{conversation.title}</span>
              <time
                dateTime={conversation.updated_at}
                className="shrink-0 text-xs text-muted-foreground tabular-nums"
              >
                {formatRelative(conversation.updated_at)}
              </time>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Things to try: two questions sent at once, one change put in the box to finish. */
const TRY = [
  { key: "sales", draft: false },
  { key: "top", draft: false },
  { key: "raise", draft: true },
] as const

function TryThese({
  onAsk,
  onDraft,
}: {
  onAsk: (text: string) => void
  onDraft: (text: string) => void
}) {
  const { t } = useTranslation()
  return (
    <section aria-label={t("ai.chat.try.title")} className="flex min-w-0 flex-col">
      <ListHead>{t("ai.chat.try.title")}</ListHead>
      <ul>
        {TRY.map(({ key, draft }) => {
          const text = t(`ai.chat.try.${key}`)
          return (
            <li key={key}>
              <button
                type="button"
                className={ROW}
                title={draft ? t("ai.chat.try.draftHint") : undefined}
                onClick={() => {
                  if (draft) {
                    onDraft(text)
                  } else {
                    onAsk(text)
                  }
                }}
              >
                <span className="min-w-0 flex-1 truncate">{text}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** The two lists side by side on a wide screen, one under the other otherwise. */
export function WelcomeLists({
  onOpen,
  onAsk,
  onDraft,
  className,
}: {
  /** Opens a recent chat; none: no recent list (the history column shows them). */
  onOpen?: ((id: string) => void) | undefined
  onAsk: (text: string) => void
  onDraft: (text: string) => void
  className?: string
}) {
  return (
    <div className={cn("grid gap-x-8 gap-y-5 xl:grid-cols-2", className)}>
      {onOpen ? <RecentChats onOpen={onOpen} /> : null}
      <TryThese onAsk={onAsk} onDraft={onDraft} />
    </div>
  )
}
