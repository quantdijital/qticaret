import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import type { AdminLegacyOrderArchiveRow } from "@qticaret/types"
import { DataTable } from "@qticaret/admin-ui/patterns/data-table"
import type { Column } from "@qticaret/admin-ui/patterns/data-table"
import { Pagination } from "@qticaret/admin-ui/patterns/pagination"
import { SearchInput } from "@qticaret/admin-ui/patterns/search-input"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import { useRecordWalk } from "@qticaret/admin-ui/hooks/use-record-walk"
import { formatDate, formatMoney } from "@qticaret/admin-ui/lib/format"
import {
  LEGACY_ARCHIVE_PAGE_SIZE,
  legacyArchiveQuery,
} from "@/features/customers/api/legacy-orders"
import { LegacyOrderDialog } from "@/features/customers/components/legacy-order-dialog"
import { ErasedBadge } from "@/features/customers/components/legacy-order-parts"
import {
  L,
  legacySourceLabel,
  legacyStatusLabel,
  legacyStatusTone,
} from "@/features/customers/legacy-orders"
import { errorText } from "@/lib/errors"

const A = "orders.archive"

/** The shortest search the server takes (`AdminGetLegacyOrders`). */
const LEGACY_SEARCH_MIN = 2

/** The name shown for who placed it: a guest's billing name, nobody when erased. */
function useCustomerLabel(order: AdminLegacyOrderArchiveRow): string {
  const { t } = useTranslation()
  const { id, name, email } = order.customer
  return order.erased
    ? t(`${A}.erasedCustomer`)
    : (name ?? email ?? (id ? t("orders.noName") : t(`${A}.guest`)))
}

/** Who placed it, beside the number where its own column is folded (phone). */
function CustomerLine({ order }: { order: AdminLegacyOrderArchiveRow }) {
  return (
    <span className="max-w-48 truncate text-xs text-muted-foreground md:hidden">
      {useCustomerLabel(order)}
    </span>
  )
}

/** Who placed it: their page when bound, a guest's billing name, or nobody when erased. */
function ArchiveCustomer({ order }: { order: AdminLegacyOrderArchiveRow }) {
  const { id, name, email } = order.customer
  const label = useCustomerLabel(order)
  return (
    <div className="flex min-w-0 flex-col">
      {id ? (
        <Link
          to="/customers/$id"
          params={{ id }}
          // The row opens the order; the name opens the customer
          onClick={(event) => {
            event.stopPropagation()
          }}
          className="truncate text-sm font-medium underline-offset-4 hover:underline"
        >
          {label}
        </Link>
      ) : (
        <span className="truncate text-sm text-muted-foreground">{label}</span>
      )}
      {!order.erased && name && email ? (
        <span className="truncate text-xs text-muted-foreground">{email}</span>
      ) : null}
    </div>
  )
}

function useColumns(
  onOpen: (order: AdminLegacyOrderArchiveRow) => void
): Column<AdminLegacyOrderArchiveRow>[] {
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
          <CustomerLine order={order} />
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
      key: "customer",
      header: t(`${A}.columns.customer`),
      className: "hidden md:table-cell max-w-56",
      cell: (order) => <ArchiveCustomer order={order} />,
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
      className: "hidden xl:table-cell",
      cell: (order) => (
        <span className="text-xs text-muted-foreground">{legacySourceLabel(t, order.source)}</span>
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
 * Siparişler > Önceki platform (adr/0042 §4): every order moved in from the
 * shop's old platform, every customer's and the guests', newest first, a
 * page at a time, found by number, a customer's name or e-mail. Read-only:
 * a row opens the order in the customer page's window; no bulk actions, no
 * shipping, refunds or invoices.
 */
export function LegacyArchiveCard({
  q,
  page,
  onSearch,
  onPage,
}: {
  q: string
  /** 0-based. */
  page: number
  onSearch: (q: string) => void
  onPage: (page: number) => void
}) {
  const { t } = useTranslation()
  const typed = q.trim().length
  // The server takes two characters at least: one waits for the next, unasked
  const tooShort = typed > 0 && typed < LEGACY_SEARCH_MIN
  const list = useQuery({ ...legacyArchiveQuery(q, page), enabled: !tooShort })
  const walk = useRecordWalk(list.data?.legacy_orders, (order) => order.id)
  const columns = useColumns(walk.show)
  return (
    <SectionCard title={t(`${A}.title`)} description={t(`${A}.description`)} flush>
      <div className="px-5 pb-3">
        <SearchInput value={q} onChange={onSearch} placeholder={t(`${A}.search`)} />
      </div>
      {tooShort ? (
        <p className="px-5 pb-5 text-sm text-muted-foreground">
          {t(`${A}.searchTooShort`, { count: LEGACY_SEARCH_MIN })}
        </p>
      ) : list.isError ? (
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
            empty={
              <p className="text-sm text-muted-foreground">
                {t(q.trim() === "" ? `${A}.empty` : `${A}.noMatch`)}
              </p>
            }
          />
          {list.data && list.data.count > LEGACY_ARCHIVE_PAGE_SIZE ? (
            <Pagination
              page={page}
              pageSize={LEGACY_ARCHIVE_PAGE_SIZE}
              count={list.data.count}
              onPageChange={onPage}
            />
          ) : null}
        </>
      )}
      <LegacyOrderDialog
        customerId={null}
        order={walk.open}
        steps={walk.steps}
        onClose={walk.close}
      />
    </SectionCard>
  )
}
