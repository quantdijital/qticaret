import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { INSET_PRESS_CLASS, InsetRow, InsetSection } from "@qticaret/admin-ui/patterns/inset-group"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { Avatar, AvatarFallback } from "@qticaret/admin-ui/ui/avatar"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import { formatCount, formatMoney, formatRelative } from "@qticaret/admin-ui/lib/format"
import { initials } from "@/components/layout/initials"
import { useCan } from "@/features/auth/api/staff"
import { pendingQuery } from "@/features/dashboard/api/pending"
import { recentOrdersQuery } from "@/features/dashboard/api/recent-orders"
import { tasksQuery } from "@/features/dashboard/api/tasks"
import { pendingRows } from "@/features/dashboard/components/pending-rows"
import { taskRows } from "@/features/dashboard/components/tasks-card"
import { StageBadge } from "@/features/orders/components/stage-badge"
import { errorText } from "@/lib/errors"

// The phone shows a glance: the newest few, the rest is Siparişler's
const RECENT_MAX = 5

function RowsSkeleton({ count }: { count: number }) {
  return (
    <div className="flex flex-col gap-px">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex h-16 items-center gap-3 px-4">
          <Skeleton className="h-4 flex-1" />
          <Skeleton className="h-4 w-12" />
        </div>
      ))}
    </div>
  )
}

/**
 * What waits (prototype 01 "Yapılacaklar"): only the rows with something
 * in them, the count and a chevron, each the door to its list. The same
 * rows and gates as the wide screen's card.
 */
export function MobileTasks() {
  const { t } = useTranslation()
  const query = useQuery(tasksQuery())
  const { data: pending } = useQuery(pendingQuery())
  const reach = { settings: useCan("settings"), keys: useCan("keys") }
  const rows = query.data
    ? [...taskRows(query.data, reach), ...pendingRows(pending)].filter((row) => row.count > 0)
    : []
  return (
    <InsetSection title={t("dashboard.tasks.title")}>
      {query.isError ? (
        <div className="p-4">
          <ErrorState text={errorText(t, query.error)} onRetry={() => void query.refetch()} />
        </div>
      ) : !query.data ? (
        <RowsSkeleton count={3} />
      ) : rows.length === 0 ? (
        <InsetRow title={<span className="font-normal">{t("dashboard.tasks.allClear")}</span>} />
      ) : (
        rows.map((row) => (
          <Link
            key={row.key}
            to={row.to}
            {...(row.search ? { search: row.search } : {})}
            className={INSET_PRESS_CLASS}
          >
            <InsetRow
              title={t(`dashboard.tasks.${row.key}.label`)}
              end={formatCount(row.count)}
              chevron
            />
          </Link>
        ))
      )}
    </InsetSection>
  )
}

/** The newest orders as rows (prototype 01): who, number and time, total and stage. */
export function MobileRecentOrders() {
  const { t } = useTranslation()
  const query = useQuery(recentOrdersQuery())
  const orders = query.data?.orders.slice(0, RECENT_MAX) ?? []
  return (
    <InsetSection
      title={t("dashboard.recent.title")}
      action={
        <Link to="/orders" className="text-brand-text">
          {t("mobile.overview.all")}
        </Link>
      }
    >
      {query.isError ? (
        <div className="p-4">
          <ErrorState text={errorText(t, query.error)} onRetry={() => void query.refetch()} />
        </div>
      ) : !query.data ? (
        <RowsSkeleton count={4} />
      ) : orders.length === 0 ? (
        <InsetRow title={<span className="font-normal">{t("mobile.overview.noOrders")}</span>} />
      ) : (
        orders.map((order) => {
          const name = order.customer.name ?? t("orders.noName")
          return (
            <Link
              key={order.id}
              to="/orders/$id"
              params={{ id: order.id }}
              className={INSET_PRESS_CLASS}
            >
              <InsetRow
                className="min-h-16"
                leading={
                  <Avatar className="size-10 shrink-0">
                    <AvatarFallback className="bg-muted text-sm font-semibold">
                      {initials(name)}
                    </AvatarFallback>
                  </Avatar>
                }
                title={name}
                subtitle={`#${String(order.display_id)} · ${formatRelative(order.created_at)}`}
                end={
                  <>
                    {formatMoney(order.total, order.currency_code)}
                    <StageBadge stage={order.stage} />
                  </>
                }
              />
            </Link>
          )
        })
      )}
    </InsetSection>
  )
}
