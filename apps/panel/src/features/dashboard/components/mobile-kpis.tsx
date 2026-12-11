import type { UseQueryResult } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { Sparkline } from "@qticaret/admin-ui/charts/sparkline"
import { DeltaBadge } from "@qticaret/admin-ui/patterns/delta-badge"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import { formatCount, formatMoney } from "@qticaret/admin-ui/lib/format"
import type { DashboardOverview } from "@/features/dashboard/api/overview"

const TILE = "flex min-w-0 flex-col gap-1 rounded-xl bg-card p-4"
const LABEL = "text-[15px] leading-5 text-muted-foreground"

/**
 * The period's numbers on a phone (prototype 01): sales large with its
 * change and its curve, orders (with the average basket) and units sold
 * two by two under it. Numbers only, no icons or prose.
 */
function Tiles({ overview }: { overview: DashboardOverview }) {
  const { t } = useTranslation()
  const { totals, series, currency_code: currency, period } = overview
  const money = (amount: string) => formatMoney(amount, currency)
  return (
    <>
      <div data-testid="mobile-kpi-sales" className={TILE}>
        <span className={LABEL}>{t("dashboard.kpi.sales")}</span>
        <span className="truncate text-[32px] leading-[38px] font-[650] tracking-[-0.03em] tabular-nums">
          {money(totals.sales.current)}
        </span>
        <div className="flex items-end justify-between gap-3">
          <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-muted-foreground">
            <DeltaBadge
              current={Number(totals.sales.current)}
              previous={Number(totals.sales.previous)}
            />
            <span className="truncate">{t(`period.compare.${period.key}`)}</span>
          </span>
          {series.length > 1 ? (
            <Sparkline
              values={series.map((row) => Number(row.sales))}
              className="h-9 w-24 shrink-0"
            />
          ) : null}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className={TILE}>
          <span className={LABEL}>{t("dashboard.kpi.orders")}</span>
          <span className="text-2xl leading-8 font-[650] tabular-nums">
            {formatCount(totals.orders.current)}
          </span>
          <span className="truncate text-sm text-muted-foreground">
            {t("mobile.overview.average", { amount: money(totals.average_order.current) })}
          </span>
        </div>
        <div className={TILE}>
          <span className={LABEL}>{t("dashboard.kpi.units")}</span>
          <span className="text-2xl leading-8 font-[650] tabular-nums">
            {formatCount(totals.units.current)}
          </span>
          <span className="flex">
            <DeltaBadge current={totals.units.current} previous={totals.units.previous} />
          </span>
        </div>
      </div>
    </>
  )
}

export function MobileKpis({ query }: { query: UseQueryResult<DashboardOverview> }) {
  const { t } = useTranslation()
  return (
    <section aria-label={t("dashboard.kpi.label")} className="flex flex-col gap-3">
      {query.data ? (
        <Tiles overview={query.data} />
      ) : (
        <>
          <Skeleton className="h-[8.5rem] rounded-xl" />
          <div className="grid grid-cols-2 gap-3">
            <Skeleton className="h-24 rounded-xl" />
            <Skeleton className="h-24 rounded-xl" />
          </div>
        </>
      )}
    </section>
  )
}
