import { useQuery } from "@tanstack/react-query"
import { Link, getRouteApi, useNavigate } from "@tanstack/react-router"
import { Info } from "lucide-react"
import { useTranslation } from "react-i18next"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { legacyArchiveCountQuery } from "@/features/customers/api/legacy-orders"
import type { OrderBoard } from "@/features/orders/api/orders"
import { OrderBoardCard } from "@/features/orders/components/order-board-card"
import { useCustomerFilter } from "@/features/orders/components/customer-filter"
import { LegacyArchiveCard } from "@/features/orders/components/legacy-archive-card"
import { OrderViewTabs } from "@/features/orders/components/order-view-tabs"
import { OrdersHeaderActions } from "@/features/orders/components/orders-header-actions"
import { cleanSearch, filtersOf } from "@/features/orders/search"
import type { OrderListSearch } from "@/features/orders/search"
import { LimitNotice } from "@/features/settings/components/limit-notice"

const route = getRouteApi("/_auth/orders/")

/** A search here that found wholesale orders: they are under Toptancılar > Siparişler. */
function WholesaleMatches({ board, q }: { board: OrderBoard; q: string }) {
  const { t } = useTranslation()
  const count = board.wholesale_matches ?? 0
  if (count === 0) {
    return null
  }
  return (
    <p className="flex items-start gap-1.5 px-5 pb-3 text-[13px] text-muted-foreground">
      <Info className="h-lh w-3.5 shrink-0" aria-hidden="true" />
      <span>
        {t("orders.wholesaleMatches", { count })}{" "}
        <Link
          to="/wholesale/orders"
          search={{ q }}
          className="font-medium text-foreground underline-offset-4 hover:underline"
        >
          {t("orders.wholesaleMatchesLink")}
        </Link>
      </span>
    </p>
  )
}

/**
 * Every retail order by stage (docs/06 §4): what needs packing first, then
 * the rest. A wholesaler's orders are on Toptancılar > Siparişler (ADR-0068
 * Ek 2026-11-15 (2)); a search here that finds one says so. A shop moved
 * in from another platform has its old orders here too, read-only, under
 * "Önceki platform" (adr/0042 §4): the switch shows only when there are any.
 */
export function OrdersPage() {
  const { t } = useTranslation()
  const search = route.useSearch()
  const navigate = useNavigate()
  const page = (search.page ?? 1) - 1
  const filters = filtersOf(search)
  const setSearch = (next: OrderListSearch) => {
    void navigate({ to: "/orders", search: cleanSearch({ ...search, ...next }), replace: true })
  }
  // One customer's orders: from the order's customer card or their page (`?customer=`)
  const customerFilter = useCustomerFilter(search.customer, (customer) => {
    setSearch({ customer, page: 1 })
  })
  // The old platform's archive (adr/0042 §4): its switch only when it holds any
  const archive = useQuery(legacyArchiveCountQuery())
  const archiveCount = archive.data ?? 0
  const view = archiveCount > 0 && search.part === "legacy" ? "legacy" : "current"

  const board = (
    <OrderBoardCard
      filters={filters}
      page={page}
      search={search}
      onSearch={setSearch}
      onRefilter={(next) => {
        setSearch({ ...next, page: 1 })
      }}
      extraFilters={customerFilter}
      notice={(found) => <WholesaleMatches board={found} q={filters.q} />}
    />
  )

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("nav.orders")}
        description={t("orders.description")}
        action={view === "current" ? <OrdersHeaderActions filters={filters} /> : undefined}
      />
      {/* adr/0061 Ek C14: the month's orders near or past the package's limit; never stopped */}
      <LimitNotice limit="orders_per_month" />
      {/* A link to the archive waits for its count, rather than loading the board first */}
      {archive.isPending && search.part === "legacy" ? null : archiveCount > 0 ? (
        <OrderViewTabs
          view={view}
          legacyCount={archiveCount}
          // Each view starts afresh: the board's filters mean nothing to the archive
          onView={(chosen) => {
            void navigate({ to: "/orders", search: chosen === "legacy" ? { part: "legacy" } : {} })
          }}
          current={board}
          legacy={
            <LegacyArchiveCard
              q={search.q ?? ""}
              page={page}
              onSearch={(q) => {
                setSearch({ q, page: 1 })
              }}
              onPage={(shown) => {
                setSearch({ page: shown + 1 })
              }}
            />
          }
        />
      ) : (
        board
      )}
    </div>
  )
}
