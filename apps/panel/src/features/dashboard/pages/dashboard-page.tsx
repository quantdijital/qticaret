import { useQuery } from "@tanstack/react-query"
import { getRouteApi } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { overviewQuery } from "@/features/dashboard/api/overview"
import { CatalogHealthCard } from "@/features/dashboard/components/catalog-health-card"
import { CategorySalesCard } from "@/features/dashboard/components/category-sales-card"
import { DashboardHeader } from "@/features/dashboard/components/dashboard-header"
import { InsightsCard } from "@/features/dashboard/components/insights-card"
import { KpiRow } from "@/features/dashboard/components/kpi-row"
import { OrderStatusCard } from "@/features/dashboard/components/order-status-card"
import { RecentOrdersCard } from "@/features/dashboard/components/recent-orders-card"
import { SalesChartCard } from "@/features/dashboard/components/sales-chart-card"
import { SeoScoreCard } from "@/features/dashboard/components/seo-score-card"
import { SetupBanner } from "@/features/dashboard/components/setup-banner"
import { AssistantInvite } from "@/features/assistant/assistant-invite"
import { InstallCard } from "@/features/push/install-card"
import { AiCreditsLowBanner } from "@/features/ai/components/ai-credits-low-banner"
import { TasksCard } from "@/features/dashboard/components/tasks-card"
import { TopProductsCard } from "@/features/dashboard/components/top-products-card"
import { OtherCurrencies } from "@/features/reports/components/other-currencies"
import { defaultPeriodFor } from "@/features/dashboard/period"
import { useIsMobile } from "@qticaret/admin-ui/hooks/use-mobile"
import { useMobileBar } from "@qticaret/admin-ui/hooks/use-mobile-bar"
import { DashboardMobile } from "@/features/dashboard/components/dashboard-mobile"
import type { PeriodKey } from "@/features/dashboard/period"
import { formatCount } from "@qticaret/admin-ui/lib/format"

interface DashboardPageProps {
  period: PeriodKey
  onPeriodChange: (period: PeriodKey) => void
}

/**
 * The shop at a glance (docs/06 Dashboard): the period's numbers, what
 * stands out this week, the sales curve, what waits, recent orders, what sells and the SEO score; full width, a
 * 12-column grid from wide screens down to one column on phones.
 */
export function DashboardPage({ period, onPeriodChange }: DashboardPageProps) {
  // A phone with the app shell draws its own Özet (prototype 01); the queries are the same
  const mobile = useIsMobile()
  const bar = useMobileBar()
  if (mobile && bar.host) {
    return <DashboardMobile period={period} onPeriodChange={onPeriodChange} />
  }
  return <DashboardWide period={period} onPeriodChange={onPeriodChange} />
}

function DashboardWide({ period, onPeriodChange }: DashboardPageProps) {
  const { t } = useTranslation()
  const overview = useQuery(overviewQuery(period))
  return (
    <div className="flex flex-col gap-[var(--grid-gap)]">
      <DashboardHeader period={period} onPeriodChange={onPeriodChange} />
      <SetupBanner />
      <AiCreditsLowBanner />
      <AssistantInvite />
      <InstallCard />
      <KpiRow query={overview} />
      <OtherCurrencies rows={overview.data?.other_currencies} />
      {/* On a phone the day's orders come first, then what waits (adr/0094 §8): the cards
          keep their places from md up, the grid only reorders them below it */}
      <div className="grid grid-cols-1 gap-[var(--grid-gap)] xl:grid-cols-12">
        <InsightsCard className="xl:col-span-12" />
        <SalesChartCard query={overview} className="xl:col-span-8" />
        <TasksCard className="max-md:-order-1 xl:col-span-4" />
        <RecentOrdersCard className="max-md:-order-2 xl:col-span-8" />
        {/* Best sellers and the SEO score share the column beside the recent orders */}
        <div className="flex flex-col gap-[var(--grid-gap)] xl:col-span-4">
          <TopProductsCard query={overview} className="flex-1" />
          <SeoScoreCard />
        </div>
        <OrderStatusCard query={overview} className="lg:col-span-1 xl:col-span-4" />
        <CategorySalesCard query={overview} className="xl:col-span-4" />
        <CatalogHealthCard className="xl:col-span-4" />
      </div>
      {overview.data?.capped ? (
        <p className="text-xs text-muted-foreground">
          {t("dashboard.capped", { count: formatCount(5000) })}
        </p>
      ) : null}
    </div>
  )
}

const route = getRouteApi("/_auth/")

/**
 * The route's page: the period lives in the URL (`/?period=7d`), so a link
 * keeps it. Unchosen, a phone shows today (adr/0094 §8: a glance at the
 * day) and a wider screen the last 30 days; a choice stays as made.
 */
export function DashboardRoute() {
  const { period } = route.useSearch()
  const navigate = route.useNavigate()
  const fallback = defaultPeriodFor(useIsMobile())
  return (
    <DashboardPage
      period={period ?? fallback}
      onPeriodChange={(next) => {
        void navigate({
          search: { period: next === fallback ? undefined : next },
          replace: true,
        })
      }}
    />
  )
}
