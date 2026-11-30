import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { SUPPORT_CATEGORIES } from "@qticaret/types/control-plane"
import type { SupportCategory } from "@qticaret/types/control-plane"
import { formatDateTime } from "@qticaret/admin-ui/lib/format"
import { DataTable } from "@qticaret/admin-ui/patterns/data-table"
import type { Column } from "@qticaret/admin-ui/patterns/data-table"
import { FilterTabs } from "@qticaret/admin-ui/patterns/filter-tabs"
import { Pagination } from "@qticaret/admin-ui/patterns/pagination"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@qticaret/admin-ui/ui/select"
import {
  SUPPORT_FILTER_STATES,
  SUPPORT_PAGE_SIZE,
  supportListQuery,
  supportShopsQuery,
} from "@/features/support/api"
import type { SupportFilterState, SupportFilters, SupportRow } from "@/features/support/api"
import { SupportStateBadge } from "@/features/support/components/state-badge"
import { ThreadDialog } from "@/features/support/components/thread-dialog"
import { errorText } from "@/lib/errors"

// Radix's Select takes no empty value: "every shop" and "every category" are this
const EVERY = "all"

interface RequestsCardProps {
  filters: SupportFilters
  onChange: (next: Partial<SupportFilters>) => void
  /** One shop's tab: no shop column, no shop filter. */
  shopFixed?: boolean
}

function ShopFilter({
  value,
  onChange,
}: {
  value?: string | undefined
  onChange: (next?: string) => void
}) {
  const { t } = useTranslation()
  const shops = useQuery(supportShopsQuery())
  return (
    <Select
      value={value ?? EVERY}
      onValueChange={(next) => {
        onChange(next === EVERY ? undefined : next)
      }}
    >
      <SelectTrigger aria-label={t("support.filters.shop")} className="w-full sm:w-56">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={EVERY}>{t("support.filters.allShops")}</SelectItem>
        {(shops.data?.tenants ?? []).map((shop) => (
          <SelectItem key={shop.id} value={shop.id}>
            {shop.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/**
 * The shops' support requests (adr/0061 Ek "Destek talepleri"): by state
 * (open, ours to answer, closed, all), shop and category, the newest
 * activity first, a page at a time. A row opens its thread in the one
 * standard dialog; one the shop wrote on since we last read it is marked.
 */
export function RequestsCard({ filters, onChange, shopFixed = false }: RequestsCardProps) {
  const { t } = useTranslation()
  const list = useQuery(supportListQuery(filters))
  const [open, setOpen] = useState<string | null>(null)
  const columns: Column<SupportRow>[] = [
    {
      key: "subject",
      header: t("support.columns.subject"),
      fill: true,
      cell: (row) => (
        <div className="flex min-w-0 items-start gap-2">
          <span
            aria-hidden="true"
            className={
              row.unread
                ? "mt-1.5 size-2 shrink-0 rounded-full bg-primary"
                : "mt-1.5 size-2 shrink-0"
            }
          />
          <div className="flex min-w-0 flex-col">
            <span className={row.unread ? "truncate font-semibold" : "truncate font-medium"}>
              {row.subject}
            </span>
            <span className="truncate text-xs text-muted-foreground">
              {t("support.number", { number: row.number })}
              {shopFixed ? null : <span className="xl:hidden">{` · ${row.tenant.name}`}</span>}
              {row.unread ? <span className="sr-only">{` · ${t("support.unread")}`}</span> : null}
            </span>
          </div>
        </div>
      ),
    },
    ...(shopFixed
      ? []
      : [
          {
            key: "shop",
            header: t("support.columns.shop"),
            className: "hidden xl:table-cell",
            cell: (row: SupportRow) => <span className="truncate">{row.tenant.name}</span>,
          },
        ]),
    {
      key: "category",
      header: t("support.columns.category"),
      className: "hidden md:table-cell whitespace-nowrap",
      cell: (row) => t(`support.categories.${row.category}`),
    },
    {
      key: "state",
      header: t("support.columns.state"),
      cell: (row) => <SupportStateBadge state={row.state} />,
    },
    {
      key: "assignee",
      header: t("support.columns.assignee"),
      className: "hidden lg:table-cell",
      cell: (row) => row.assignee?.name ?? "—",
    },
    {
      key: "activity",
      header: t("support.columns.activity"),
      className: "hidden sm:table-cell whitespace-nowrap tabular-nums",
      cell: (row) => formatDateTime(row.last_message_at),
    },
  ]
  return (
    <>
      {list.isError ? (
        <ErrorState text={errorText(t, list.error)} onRetry={() => void list.refetch()} />
      ) : (
        <SectionCard title={t("support.list")} flush>
          <FilterTabs<SupportFilterState>
            label={t("support.filters.state")}
            value={filters.state}
            onChange={(next) => {
              onChange({ state: next, page: 0 })
            }}
            tabs={SUPPORT_FILTER_STATES.map((each) => ({
              key: each,
              label: t(`support.filters.states.${each}`),
            }))}
          />
          <div className="flex flex-col gap-3 border-b px-5 py-3 sm:flex-row">
            {shopFixed ? null : (
              <ShopFilter
                value={filters.tenant}
                onChange={(next) => {
                  onChange({ tenant: next, page: 0 })
                }}
              />
            )}
            <Select
              value={filters.category ?? EVERY}
              onValueChange={(next) => {
                onChange({
                  category: next === EVERY ? undefined : (next as SupportCategory),
                  page: 0,
                })
              }}
            >
              <SelectTrigger aria-label={t("support.filters.category")} className="w-full sm:w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={EVERY}>{t("support.filters.allCategories")}</SelectItem>
                {SUPPORT_CATEGORIES.map((each) => (
                  <SelectItem key={each} value={each}>
                    {t(`support.categories.${each}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DataTable
            columns={columns}
            rows={list.data?.requests}
            rowKey={(row) => row.id}
            onRowClick={(row) => {
              setOpen(row.id)
            }}
            loading={list.isPending}
            stale={list.isPlaceholderData}
            empty={t(`support.empty.${filters.state}`)}
          />
          <Pagination
            page={filters.page}
            pageSize={SUPPORT_PAGE_SIZE}
            count={list.data?.count ?? 0}
            onPageChange={(next) => {
              onChange({ page: next })
            }}
          />
        </SectionCard>
      )}
      {open ? (
        <ThreadDialog
          id={open}
          onClose={() => {
            setOpen(null)
          }}
        />
      ) : null}
    </>
  )
}
