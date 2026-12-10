import { useQuery } from "@tanstack/react-query"
import { ChevronRight, CircleCheck, CircleX, Coins, Lightbulb, Sparkles } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { EmptyState, ErrorState } from "@qticaret/admin-ui/patterns/states"
import { Alert, AlertDescription } from "@qticaret/admin-ui/ui/alert"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import { aiCreditsQuery, mayReadCredits } from "@/features/ai/api/credits"
import { aiUsageReportQuery, creditTableOf, topCreditTasks } from "@/features/ai/api/usage-report"
import type { AiUsageRange, AiUsageReport } from "@/features/ai/api/usage-report"
import { AiUsageExportButton } from "@/features/ai/components/ai-usage-export"
import { useStaff } from "@/features/auth/api/staff"
import { ReportTiles } from "@/features/reports/components/report-tiles"
import { AiCreditsLowBanner } from "@/features/ai/components/ai-credits-low-banner"
import { AiUsageRangePicker } from "@/features/settings/components/ai-usage-range"
import {
  DayChart,
  FundingCard,
  StaffTable,
  TaskTable,
} from "@/features/settings/components/ai-usage-tables"
import { usageTaskName } from "@/features/ai/usage-names"
import { errorText } from "@/lib/errors"

const U = "ai.usageReport"

/** Tasks with a tip of their own when they lead the spending; the rest get the general one. */
const TIPPED = new Set([
  "product_description",
  "translation",
  "image_scene",
  "assistant",
  "seo_title",
])

/**
 * Settings > Yapay zekâ > Kullanım ("Yapay zekâ kullanımı"), owner and
 * admin only: a period's AI calls, the credits they spent and how many
 * gave nothing; the three tasks that spent most with a tip; by day, by
 * task, by staff member and by funding path (when both were used); the
 * file; and what each task costs. Credits and counts only: the service's
 * cost is the platform's, never shown here.
 */
export function AiUsageReportTab() {
  const { t } = useTranslation()
  const role = useStaff()?.role
  const allowed = mayReadCredits(role)
  const [range, setRange] = useState<AiUsageRange>({ period: "this_month" })
  const report = useQuery({ ...aiUsageReportQuery(range), enabled: allowed })
  const wallet = useQuery({ ...aiCreditsQuery(), enabled: allowed }).data
  if (!allowed) {
    return <EmptyState text={t(`${U}.notAllowed`)} />
  }
  const data = report.data
  const walletTasks = wallet?.available ? wallet.tasks : undefined
  return (
    <div className="flex flex-col gap-6">
      <AiCreditsLowBanner />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <AiUsageRangePicker value={range} onChange={setRange} />
        {data && data.totals.calls > 0 ? <AiUsageExportButton range={range} format="xlsx" /> : null}
      </div>
      {report.isError ? (
        <ErrorState text={errorText(t, report.error)} onRetry={() => void report.refetch()} />
      ) : (
        <ReportTiles label={t(`${U}.title`)} tiles={data ? tilesOf(t, data) : null} />
      )}
      {data?.totals.calls === 0 ? <EmptyState text={t(`${U}.empty`)} /> : null}
      {data && data.totals.calls > 0 ? <Body report={data} range={range} /> : null}
      {walletTasks !== undefined || (data?.funding.platform_credit.calls ?? 0) > 0 ? (
        <CreditTable wallet={walletTasks} />
      ) : null}
    </div>
  )
}

function tilesOf(t: ReturnType<typeof useTranslation>["t"], data: AiUsageReport) {
  const notUsed = data.totals.failed + data.totals.refused
  return [
    { key: "calls", icon: Sparkles, label: t(`${U}.calls`), value: formatCount(data.totals.calls) },
    {
      key: "credits",
      icon: Coins,
      label: t(`${U}.creditsSpent`),
      value: formatCount(data.totals.credits),
    },
    {
      key: "succeeded",
      icon: CircleCheck,
      label: t(`${U}.succeeded`),
      value: formatCount(data.totals.succeeded),
    },
    {
      key: "failed",
      icon: CircleX,
      label: t(`${U}.notUsedTile`),
      value: formatCount(notUsed),
      hint: t(`${U}.notUsedHint`, {
        refused: formatCount(data.totals.refused),
        failed: formatCount(data.totals.failed),
      }),
    },
  ]
}

/** The period's breakdowns once there is anything to break down. */
function Body({ report, range }: { report: AiUsageReport; range: AiUsageRange }) {
  const platform = report.funding.platform_credit.calls > 0
  const own = report.funding.own_key.calls > 0
  return (
    <>
      <TopTasks report={report} />
      <DayChart report={report} platform={platform} />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <TaskTable report={report} range={range} tokens={own} />
        <StaffTable report={report} range={range} />
      </div>
      {platform && own ? <FundingCard report={report} /> : null}
    </>
  )
}

/** "En çok kredi harcayan 3 iş" and one tip for the first of them. */
function TopTasks({ report }: { report: AiUsageReport }) {
  const { t } = useTranslation()
  const top = topCreditTasks(report)
  const first = top[0]
  if (!first) {
    return null
  }
  const names = top
    .map((task) =>
      t(`${U}.topItem`, { name: usageTaskName(t, task.id), credits: formatCount(task.credits) })
    )
    .join(", ")
  return (
    <Alert role="note">
      <Lightbulb aria-hidden="true" />
      <AlertDescription className="text-foreground">
        <span>{t(`${U}.top`, { count: top.length, names })}</span>
        <span className="text-muted-foreground">
          {t(TIPPED.has(first.id) ? `${U}.tips.${first.id}` : `${U}.tips.general`)}
        </span>
      </AlertDescription>
    </Alert>
  )
}

/** "Kredi tablosu": what one operation of each task costs, the cheapest first. */
function CreditTable({ wallet }: { wallet: Record<string, number> | undefined }) {
  const { t } = useTranslation()
  const rows = creditTableOf(wallet)
  return (
    <SectionCard title={t(`${U}.creditTable`)} description={t(`${U}.creditTableHint`)}>
      <details className="group text-[13px]">
        <summary className="flex w-fit cursor-pointer list-none items-center gap-1 text-muted-foreground hover:text-foreground">
          <ChevronRight
            className="size-3.5 transition-transform group-open:rotate-90"
            aria-hidden="true"
          />
          {t(`${U}.creditTableShow`, { count: rows.length })}
        </summary>
        <table className="mt-2 w-full max-w-md">
          <thead className="sr-only">
            <tr>
              <th scope="col">{t(`${U}.task`)}</th>
              <th scope="col">{t(`${U}.credits`)}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([task, cost]) => (
              <tr key={task} className="border-b last:border-b-0">
                <th scope="row" className="py-1 pr-3 text-left font-normal">
                  {usageTaskName(t, task)}
                </th>
                <td className="py-1 text-right tabular-nums">
                  {t("ai.credits.cost", { credits: formatCount(cost) })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </SectionCard>
  )
}
