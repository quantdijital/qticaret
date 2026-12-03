import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { ChevronRight, Lightbulb, TrendingUp, TriangleAlert, X } from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { AiSparkle } from "@qticaret/admin-ui/ui/ai-sparkle"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { AI_ASSISTANT_FLAG } from "@/features/assistant/assistant-state"
import { useCurrentUser } from "@/features/auth/api/me"
import { insightsQuery } from "@/features/dashboard/api/insights"
import type { Insight, InsightSeverity } from "@/features/dashboard/api/insights"
import { describeInsight } from "@/features/dashboard/insights/describe"
import type { DescribedInsight } from "@/features/dashboard/insights/describe"
import { hiddenThisWeek, hideThisWeek } from "@/features/dashboard/insights/dismissed"
import { isAskable } from "@/features/chat/questions"
import { useFeatureState } from "@/features/settings/api/features"

const LOOK: Record<InsightSeverity, { icon: LucideIcon; tone: string }> = {
  warn: { icon: TriangleAlert, tone: "bg-warning-soft text-warning-text" },
  good: { icon: TrendingUp, tone: "bg-success-soft text-success-text" },
  info: { icon: Lightbulb, tone: "bg-info-soft text-info-text" },
}

function InsightRow({
  insight,
  described,
  chat,
  onHide,
}: {
  insight: Insight
  described: DescribedInsight
  chat: boolean
  onHide: () => void
}) {
  const { t } = useTranslation()
  const look = LOOK[insight.severity]
  const { link } = described
  return (
    <li className="flex flex-col gap-2 border-t px-5 py-3 first:border-t-0 sm:flex-row sm:items-center sm:gap-3">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span
          className={cn("flex size-8 shrink-0 items-center justify-center rounded-md", look.tone)}
        >
          <look.icon className="size-4" aria-hidden="true" />
          <span className="sr-only">{t(`dashboard.insights.severity.${insight.severity}`)}</span>
        </span>
        <p className="min-w-0 flex-1 self-center text-sm leading-5">{described.text}</p>
      </div>
      <div className="flex shrink-0 items-center gap-1 pl-11 sm:pl-0">
        {link ? (
          <Button asChild size="xs" variant="ghost">
            <Link to={link.to} {...(link.search ? { search: link.search } : {})}>
              {t(`dashboard.insights.open.${link.label}`)}
              <ChevronRight aria-hidden="true" />
            </Link>
          </Button>
        ) : null}
        {chat && isAskable(insight.question_key) ? (
          <Button asChild size="xs" variant="outline" className="ai-chip">
            <Link to="/chat" search={{ q: insight.question_key }}>
              <AiSparkle className="size-3.5" />
              {t("dashboard.insights.ask")}
            </Link>
          </Button>
        ) : null}
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          aria-label={t("dashboard.insights.hide")}
          title={t("dashboard.insights.hide")}
          onClick={onHide}
        >
          <X aria-hidden="true" />
        </Button>
      </div>
    </li>
  )
}

/**
 * "Öne çıkanlar" (docs/06 Dashboard): what changed or stands out this
 * week, found by rules on the server without a model. Each row says it in
 * one sentence, opens the screen to look closer and, with the assistant on,
 * asks the chat why. A row can be hidden for the week in this browser. The
 * card is left out while there is nothing to say, and when it fails: it
 * never holds the page up.
 */
export function InsightsCard({ className }: { className?: string }) {
  const { t } = useTranslation()
  const query = useQuery(insightsQuery())
  const chat = useFeatureState(AI_ASSISTANT_FLAG) === true
  // Hidden per person: until who is signed in is read, only this page's hides count
  const userId = useCurrentUser()?.id ?? null
  const kept = useMemo(
    () => (userId === null ? new Set<string>() : hiddenThisWeek(userId)),
    [userId]
  )
  const [hiddenNow, setHiddenNow] = useState<ReadonlySet<string>>(() => new Set())
  const hidden = new Set([...kept, ...hiddenNow])
  if (query.isPending) {
    return (
      <SectionCard title={t("dashboard.insights.title")} flush className={className}>
        <div className="flex flex-col gap-3 px-5 pb-5" aria-busy="true">
          {[0, 1].map((index) => (
            <Skeleton key={index} className="h-9 w-full" />
          ))}
        </div>
      </SectionCard>
    )
  }
  // A key this panel has no words for (a newer server) is left out
  const shown = (query.data?.insights ?? []).flatMap((insight) => {
    const described = hidden.has(insight.key) ? null : describeInsight(insight, t)
    return described ? [{ insight, described }] : []
  })
  if (shown.length === 0) {
    return null
  }
  return (
    <SectionCard
      title={t("dashboard.insights.title")}
      description={t("dashboard.insights.description")}
      flush
      className={className}
    >
      <ul className="flex flex-col">
        {shown.map(({ insight, described }) => (
          <InsightRow
            key={insight.key}
            insight={insight}
            described={described}
            chat={chat}
            onHide={() => {
              if (userId !== null) {
                hideThisWeek(userId, insight.key)
              }
              setHiddenNow((now) => new Set([...now, insight.key]))
            }}
          />
        ))}
      </ul>
    </SectionCard>
  )
}
