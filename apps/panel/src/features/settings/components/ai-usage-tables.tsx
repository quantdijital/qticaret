import type { TFunction } from "i18next"
import { useTranslation } from "react-i18next"
import { ColumnChart } from "@qticaret/admin-ui/charts/column-chart"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@qticaret/admin-ui/ui/table"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import type { AiUsageRange, AiUsageReport } from "@/features/ai/api/usage-report"
import { AiUsageExportButton } from "@/features/ai/components/ai-usage-export"
import { requesterName, usageTaskName } from "@/features/ai/usage-names"

const U = "ai.usageReport"

const credits = (t: TFunction, value: number) =>
  value > 0 ? t(`${U}.creditsValue`, { count: value, amount: formatCount(value) }) : "—"

/** By task: calls (the ones that gave nothing beside), credits, and the own key's tokens. */
export function TaskTable({
  report,
  range,
  tokens,
}: {
  report: AiUsageReport
  range: AiUsageRange
  tokens: boolean
}) {
  const { t } = useTranslation()
  return (
    <SectionCard
      title={t(`${U}.byTask`)}
      action={<AiUsageExportButton range={range} format="csv" table="tasks" />}
      flush
    >
      <Table aria-label={t(`${U}.byTask`)}>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="pl-5">{t(`${U}.task`)}</TableHead>
            <TableHead className="text-right">{t(`${U}.calls`)}</TableHead>
            <TableHead className={tokens ? "text-right" : "pr-5 text-right"}>
              {t(`${U}.credits`)}
            </TableHead>
            {tokens ? <TableHead className="pr-5 text-right">{t(`${U}.tokens`)}</TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {report.tasks.map((line) => (
            <TableRow key={line.id}>
              <TableHead scope="row" className="pl-5 font-normal">
                {usageTaskName(t, line.id)}
              </TableHead>
              <TableCell className="text-right tabular-nums">
                {formatCount(line.calls)}
                {line.failed + line.refused > 0 ? (
                  <span className="block text-xs text-muted-foreground">
                    {t(`${U}.notUsed`, { count: line.failed + line.refused })}
                  </span>
                ) : null}
              </TableCell>
              <TableCell className={tokens ? "text-right tabular-nums" : "pr-5 text-right"}>
                {credits(t, line.credits)}
              </TableCell>
              {tokens ? (
                <TableCell className="pr-5 text-right tabular-nums">
                  {line.own_key_calls > 0
                    ? formatCount(line.input_tokens + line.output_tokens)
                    : "—"}
                </TableCell>
              ) : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </SectionCard>
  )
}

/** By staff member: who spent how much; jobs and a shopper's search on their own rows. */
export function StaffTable({ report, range }: { report: AiUsageReport; range: AiUsageRange }) {
  const { t } = useTranslation()
  return (
    <SectionCard
      title={t(`${U}.byStaff`)}
      action={<AiUsageExportButton range={range} format="csv" table="staff" />}
      flush
    >
      <Table aria-label={t(`${U}.byStaff`)}>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="pl-5">{t(`${U}.who`)}</TableHead>
            <TableHead className="text-right">{t(`${U}.calls`)}</TableHead>
            <TableHead className="pr-5 text-right">{t(`${U}.credits`)}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {report.requesters.map((line) => (
            <TableRow key={line.id ?? "system"}>
              <TableHead scope="row" className="pl-5 font-normal">
                {requesterName(t, line)}
              </TableHead>
              <TableCell className="text-right tabular-nums">{formatCount(line.calls)}</TableCell>
              <TableCell className="pr-5 text-right tabular-nums">
                {credits(t, line.credits)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </SectionCard>
  )
}

/** By day: the calls, and the credits beside them while the platform's are in use. */
export function DayChart({ report, platform }: { report: AiUsageReport; platform: boolean }) {
  const { t } = useTranslation()
  const series = platform
    ? [{ label: t(`${U}.calls`) }, { label: t(`${U}.credits`) }]
    : [{ label: t(`${U}.calls`) }]
  return (
    <SectionCard title={t(`${U}.byDay`)}>
      <ColumnChart
        label={t(`${U}.byDayLabel`)}
        points={report.days.map((day) => ({
          label: `${day.day.slice(8, 10)}.${day.day.slice(5, 7)}`,
          values: platform ? [day.calls, day.credits] : [day.calls],
        }))}
        series={series}
        formatValue={(value) => formatCount(value)}
        formatTick={(value) => formatCount(value)}
        className="h-56"
      />
    </SectionCard>
  )
}

/** Both funding paths side by side, only when both were used in the period. */
export function FundingCard({ report }: { report: AiUsageReport }) {
  const { t } = useTranslation()
  const { platform_credit: platform, own_key: own } = report.funding
  return (
    <SectionCard title={t(`${U}.byFunding`)}>
      <dl className="grid gap-3 text-[13px] sm:grid-cols-2">
        <div className="flex flex-col gap-0.5">
          <dt className="text-muted-foreground">{t(`${U}.platform`)}</dt>
          <dd className="font-medium tabular-nums">
            {t(`${U}.platformLine`, {
              calls: formatCount(platform.calls),
              credits: formatCount(platform.credits),
            })}
          </dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-muted-foreground">{t(`${U}.ownKey`)}</dt>
          <dd className="font-medium tabular-nums">
            {t(`${U}.ownKeyLine`, {
              calls: formatCount(own.calls),
              tokens: formatCount(own.input_tokens + own.output_tokens),
            })}
          </dd>
        </div>
      </dl>
    </SectionCard>
  )
}
