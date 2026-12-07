import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import type { AdminLegacyOrderSummary } from "@qticaret/types"
import { DataTable } from "@qticaret/admin-ui/patterns/data-table"
import type { Column } from "@qticaret/admin-ui/patterns/data-table"
import { Pagination } from "@qticaret/admin-ui/patterns/pagination"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import { useRecordWalk } from "@qticaret/admin-ui/hooks/use-record-walk"
import { formatCount, formatDate, formatMoney } from "@qticaret/admin-ui/lib/format"
import { LEGACY_PAGE_SIZE, legacyOrdersQuery } from "@/features/customers/api/legacy-orders"
import { LegacyOrderDialog } from "@/features/customers/components/legacy-order-dialog"
import { ErasedBadge } from "@/features/customers/components/legacy-order-parts"
import {
  L,
  legacySourceLabel,
  legacyStatusLabel,
  legacyStatusTone,
} from "@/features/customers/legacy-orders"
import { errorText } from "@/lib/errors"

function useColumns(
  onOpen: (order: AdminLegacyOrderSummary) => void
): Column<AdminLegacyOrderSummary>[] {
  const { t } = useTranslation()
  return [
    {
      key: "number",
      header: t(`${L}.columns.number`),
      cell: (order) => (
        <div className="flex min-w-0 flex-col items-start gap-1">
          <span className="flex flex-wrap items-center gap-2">
            {/* The row opens the order; this is its keyboard way in */}
            <button
              type="button"
              className="text-left font-medium tabular-nums hover:underline"
              onClick={(event) => {
                event.stopPropagation()
                onOpen(order)
              }}
            >
              #{order.number}
            </button>
            {order.erased ? <ErasedBadge /> : null}
          </span>
          {/* The date under the number where its own column is folded */}
          <span className="text-xs text-muted-foreground sm:hidden">
            {formatDate(order.placed_at)}
          </span>
        </div>
      ),
    },
    {
      key: "date",
      header: t(`${L}.columns.date`),
      className: "hidden sm:table-cell",
      cell: (order) => (
        <span className="text-muted-foreground tabular-nums">{formatDate(order.placed_at)}</span>
      ),
    },
    {
      key: "status",
      header: t(`${L}.columns.status`),
      cell: (order) => (
        <StatusBadge tone={legacyStatusTone(order)}>{legacyStatusLabel(t, order)}</StatusBadge>
      ),
    },
    {
      key: "source",
      header: t(`${L}.columns.source`),
      className: "hidden lg:table-cell",
      cell: (order) => (
        <span className="text-xs text-muted-foreground">{legacySourceLabel(t, order.source)}</span>
      ),
    },
    {
      key: "items",
      header: t(`${L}.columns.items`),
      align: "right",
      className: "hidden md:table-cell",
      cell: (order) => (
        <span className="text-muted-foreground tabular-nums">{formatCount(order.item_count)}</span>
      ),
    },
    {
      key: "total",
      header: t(`${L}.columns.total`),
      align: "right",
      cell: (order) => (
        <span className="font-medium tabular-nums">
          {formatMoney(order.total, order.currency_code)}
        </span>
      ),
    },
  ]
}

/**
 * Müşteri > Önceki platformdan (adr/0042 §4): the customer's orders from
 * the shop's old platform, newest first, a page at a time. A row opens
 * the order read-only in the standard window; nothing here acts on it.
 * The customer page draws this tab only when there is one.
 */
export function LegacyOrdersCard({ customerId }: { customerId: string }) {
  const { t } = useTranslation()
  const [page, setPage] = useState(0)
  const list = useQuery(legacyOrdersQuery(customerId, page))
  const walk = useRecordWalk(list.data?.legacy_orders, (order) => order.id)
  const columns = useColumns(walk.show)
  return (
    <SectionCard title={t(`${L}.title`)} description={t(`${L}.description`)} flush>
      {list.isError ? (
        <div className="px-5 pb-5">
          <ErrorState text={errorText(t, list.error)} onRetry={() => void list.refetch()} />
        </div>
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={list.data?.legacy_orders}
            rowKey={(order) => order.id}
            loading={list.isPending}
            stale={list.isPlaceholderData}
            onRowClick={walk.show}
            empty={<p className="text-sm text-muted-foreground">{t(`${L}.empty`)}</p>}
          />
          {list.data && list.data.count > LEGACY_PAGE_SIZE ? (
            <Pagination
              page={page}
              pageSize={LEGACY_PAGE_SIZE}
              count={list.data.count}
              onPageChange={setPage}
            />
          ) : null}
        </>
      )}
      <LegacyOrderDialog
        customerId={customerId}
        order={walk.open}
        steps={walk.steps}
        onClose={walk.close}
      />
    </SectionCard>
  )
}
