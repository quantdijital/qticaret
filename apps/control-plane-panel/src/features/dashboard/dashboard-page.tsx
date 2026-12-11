import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { PageColumn, PageGrid } from "@qticaret/admin-ui/patterns/page-grid"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import { useMe } from "@/features/auth/api"
import { dashboardQuery, fleetOverviewQuery } from "@/features/dashboard/api"
import { clockText } from "@/features/provisioning/words"
import { operationsQuery } from "@/features/provisioning/operations"
import { InstallCard } from "@/features/push/install-card"
import { supportSummaryQuery } from "@/features/support/api"
import { canManageShops } from "@/features/tenants/permissions"
import { errorText } from "@/lib/errors"
import { AttentionCard } from "./components/attention-card"
import { FleetCard } from "./components/fleet-card"
import { MoneyCard, SupportCard } from "./components/money-card"
import { OperationsCard } from "./components/operations-card"

/** No shop yet: one sentence and the one way in. */
function FirstShop({ manager }: { manager: boolean }) {
  const { t } = useTranslation()
  return (
    <SectionCard title={t("overview.empty.title")} description={t("overview.empty.text")}>
      {manager ? (
        <Button asChild className="self-start">
          <Link to="/tenants/new">{t("tenants.create.open")}</Link>
        </Button>
      ) : (
        <p className="text-[13px] text-muted-foreground">{t("overview.empty.readonly")}</p>
      )}
    </SectionCard>
  )
}

function Loading() {
  return (
    <PageGrid>
      <PageColumn span={8}>
        <Skeleton className="h-80 rounded-xl" />
      </PageColumn>
      <PageColumn span={4}>
        <Skeleton className="h-80 rounded-xl" />
      </PageColumn>
    </PageGrid>
  )
}

/**
 * "Genel bakış" (stage one of the redesign; adr/0061 C18): the fleet as an
 * operations centre reads it. The shops by status and health, the versions
 * they run, their setup and backups; the runs under way and failed
 * (owner, operator); the shops that need someone, by reason; money and
 * support in counts. Every figure leads to the list behind it; nothing is
 * drawn that the control plane did not answer.
 */
export function DashboardPage() {
  const { t } = useTranslation()
  const me = useMe()
  const manager = canManageShops(me?.role)
  const dashboard = useQuery(dashboardQuery())
  const overview = useQuery(fleetOverviewQuery())
  const operations = useQuery(operationsQuery(manager))
  const support = useQuery(supportSummaryQuery())
  const failed = dashboard.isError ? dashboard : overview.isError ? overview : null
  const board = dashboard.data
  const fleet = overview.data
  const updated = Math.max(dashboard.dataUpdatedAt, overview.dataUpdatedAt)
  const checkedAt = updated > 0 ? clockText(new Date(updated).toISOString()).slice(0, 5) : ""
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("overview.title")}
        description={
          fleet && checkedAt
            ? t("overview.text", { count: fleet.live, time: checkedAt })
            : t("overview.textLoading")
        }
      />
      <InstallCard />
      {failed ? (
        <ErrorState text={errorText(t, failed.error)} onRetry={() => void failed.refetch()} />
      ) : !board || !fleet ? (
        <Loading />
      ) : board.shops.total === 0 && fleet.live === 0 ? (
        <FirstShop manager={manager} />
      ) : (
        <PageGrid>
          <PageColumn span={8}>
            <FleetCard dashboard={board} overview={fleet} />
            <AttentionCard
              dashboard={board}
              overview={fleet}
              operations={operations.data}
              checkedAt={checkedAt ? t("overview.attention.checkedAt", { time: checkedAt }) : null}
            />
          </PageColumn>
          {/* Stacked under the left column below xl: revenue and support side by side there */}
          <PageColumn
            span={4}
            className="md:max-xl:grid md:max-xl:grid-cols-2 md:max-xl:[&>:first-child:not(:last-child):nth-last-child(3)]:col-span-2"
          >
            {manager ? (
              operations.data ? (
                <OperationsCard operations={operations.data} />
              ) : (
                <Skeleton className="h-64 rounded-xl" />
              )
            ) : null}
            <MoneyCard dashboard={board} />
            <SupportCard summary={support.data} />
          </PageColumn>
        </PageGrid>
      )}
    </div>
  )
}
