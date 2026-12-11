import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { overviewQuery } from "@/features/dashboard/api/overview"
import type { PeriodKey } from "@/features/dashboard/period"
import { AiCreditsLowBanner } from "@/features/ai/components/ai-credits-low-banner"
import { InstallCard } from "@/features/push/install-card"
import { OtherCurrencies } from "@/features/reports/components/other-currencies"
import { errorText } from "@/lib/errors"
import { DashboardMobileHeader } from "./dashboard-mobile-header"
import { MobileKpis } from "./mobile-kpis"
import { MobileRecentOrders, MobileTasks } from "./mobile-lists"
import { SetupBanner } from "./setup-banner"

/**
 * Özet on a phone (spec §17 "bespoke", prototype 01): the large title and
 * the period, the period's numbers, what waits, the newest orders; groups
 * on the grey ground, 22 px apart. The wide screen's charts, insights and
 * lists stay in Raporlar and on the wide screen; set-up and install
 * prompts keep their place above the numbers while they are due.
 */
export function DashboardMobile({
  period,
  onPeriodChange,
}: {
  period: PeriodKey
  onPeriodChange: (period: PeriodKey) => void
}) {
  const { t } = useTranslation()
  const overview = useQuery(overviewQuery(period))
  return (
    <div data-testid="dashboard-mobile" className="flex flex-col gap-[22px]">
      <DashboardMobileHeader period={period} onPeriodChange={onPeriodChange} />
      <SetupBanner />
      <AiCreditsLowBanner />
      <InstallCard />
      {overview.isError ? (
        <ErrorState text={errorText(t, overview.error)} onRetry={() => void overview.refetch()} />
      ) : (
        <MobileKpis query={overview} />
      )}
      <OtherCurrencies rows={overview.data?.other_currencies} />
      <MobileTasks />
      <MobileRecentOrders />
    </div>
  )
}
