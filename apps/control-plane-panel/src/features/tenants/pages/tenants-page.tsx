import { useQuery } from "@tanstack/react-query"
import { Link, getRouteApi, useNavigate } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { TENANT_STATUSES } from "@qticaret/types/control-plane"
import type { TenantStatus } from "@qticaret/types/control-plane"
import { DataTable } from "@qticaret/admin-ui/patterns/data-table"
import { FilterTabs } from "@qticaret/admin-ui/patterns/filter-tabs"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { Pagination } from "@qticaret/admin-ui/patterns/pagination"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { Button } from "@qticaret/admin-ui/ui/button"
import { useMe } from "@/features/auth/api"
import { TENANTS_PAGE_SIZE, tenantsQuery } from "@/features/tenants/api"
import type { ShopView, TenantRow, TenantSort } from "@/features/tenants/api"
import { fleetColumns } from "@/features/tenants/components/fleet-columns"
import { FleetToolbar } from "@/features/tenants/components/fleet-toolbar"
import { fleetOverviewQuery } from "@/features/dashboard/api"
import { canManageShops } from "@/features/tenants/permissions"
import { errorText } from "@/lib/errors"

const route = getRouteApi("/_app/tenants/")

type View = TenantStatus | "all"

/**
 * The platform's shops as a fleet table (adr/0061 §2; stage one of the
 * redesign): by status in tabs with their counts, by a reason to look
 * (unhealthy, off target, setup open, overdue, running), by name, address
 * or Mağaza No, in the order chosen; each row its status and run under
 * way, health, version against target, last backup, setup, plan and next
 * payment. A row opens the shop's page. "Yeni mağaza" (owner, operator)
 * opens the wizard (C11), the single way in.
 */
export function TenantsPage() {
  const { t } = useTranslation()
  const me = useMe()
  const { status, q, view, sort, page } = route.useSearch()
  const navigate = useNavigate({ from: "/tenants/" })
  const list = useQuery(tenantsQuery({ status, q, view, sort, page: page - 1 }))
  const overview = useQuery(fleetOverviewQuery())
  const go = (
    next: Partial<{
      status: View
      q: string
      view: ShopView | undefined
      sort: TenantSort
      page: number
    }>
  ) => {
    void navigate({ search: (prev) => ({ ...prev, page: 1, ...next }) })
  }
  const open = (row: TenantRow) => {
    void navigate({ to: "/tenants/$id", params: { id: row.id } })
  }
  const counts = list.data?.counts
  const total = counts ? Object.values(counts).reduce((sum, n) => sum + n, 0) : undefined
  const columns = fleetColumns(t)
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("tenants.title")}
        description={t("tenants.text")}
        action={
          canManageShops(me?.role) ? (
            <Button asChild>
              <Link to="/tenants/new">{t("tenants.create.open")}</Link>
            </Button>
          ) : undefined
        }
      />
      {list.isError ? (
        <ErrorState text={errorText(t, list.error)} onRetry={() => void list.refetch()} />
      ) : (
        <SectionCard
          title={t("tenants.list")}
          {...(list.data
            ? { description: t("tenants.fleet.showing", { count: list.data.count }) }
            : {})}
          flush
        >
          <FilterTabs<View>
            label={t("tenants.tabsLabel")}
            value={status}
            onChange={(next) => {
              go({ status: next })
            }}
            tabs={[
              { key: "all", label: t("tenants.all"), count: total },
              ...TENANT_STATUSES.map((each) => ({
                key: each,
                label: t(`tenants.status.${each}`),
                count: counts?.[each],
              })),
            ]}
          />
          <FleetToolbar q={q} view={view} sort={sort} counts={overview.data?.views} onChange={go} />
          <DataTable
            columns={columns}
            rows={list.data?.tenants}
            rowKey={(row) => row.id}
            onRowClick={open}
            loading={list.isPending}
            stale={list.isPlaceholderData}
            empty={t(q || view ? "tenants.emptySearch" : "tenants.empty")}
          />
          <Pagination
            page={page - 1}
            pageSize={TENANTS_PAGE_SIZE}
            count={list.data?.count ?? 0}
            onPageChange={(next) => {
              go({ page: next + 1 })
            }}
          />
        </SectionCard>
      )}
    </div>
  )
}
