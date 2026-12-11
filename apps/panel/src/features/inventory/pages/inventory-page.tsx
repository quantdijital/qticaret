import { useQuery } from "@tanstack/react-query"
import { getRouteApi, useNavigate } from "@tanstack/react-router"
import { Loader2, PackageSearch } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { DataTable } from "@qticaret/admin-ui/patterns/data-table"
import { FilterTabs } from "@qticaret/admin-ui/patterns/filter-tabs"
import { LeaveGuard } from "@qticaret/admin-ui/patterns/leave-guard"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { Pagination } from "@qticaret/admin-ui/patterns/pagination"
import { SearchInput } from "@qticaret/admin-ui/patterns/search-input"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { useRecordWalk } from "@qticaret/admin-ui/hooks/use-record-walk"
import { Button } from "@qticaret/admin-ui/ui/button"
import {
  STOCK_PAGE_SIZE,
  STOCK_VIEWS,
  stockBoardQuery,
  useSetStock,
} from "@/features/inventory/api/stock"
import type { StockItem, StockView } from "@/features/inventory/api/stock"
import { NoLocationNotice } from "@/features/inventory/components/no-location-notice"
import { SearchWithScan } from "@/features/native/search-with-scan"
import { StockHistoryDialog } from "@/features/inventory/components/stock-history-dialog"
import { ShelfDialog } from "@/features/inventory/components/shelf-dialog"
import { useIsMobile } from "@qticaret/admin-ui/hooks/use-mobile"
import { useStockColumns } from "@/features/inventory/components/stock-columns"
import { DIGITS } from "@/features/inventory/drafts"
import type { Drafts } from "@/features/inventory/drafts"
import { shopDefaultsQuery } from "@/features/products/api/lookups"
import { errorText } from "@/lib/errors"

const route = getRouteApi("/_auth/inventory")

/** Stock (docs/06 §4): what is running out first, shelf counts edited in place and saved together. */
export function InventoryPage() {
  const { t } = useTranslation()
  const search = route.useSearch()
  const navigate = useNavigate()
  const view = search.view ?? "all"
  const page = (search.page ?? 1) - 1
  const q = search.q ?? ""
  const board = useQuery(stockBoardQuery({ view, q, page }))
  const defaults = useQuery(shopDefaultsQuery())
  const save = useSetStock()
  // Drafts belong to the list on screen: another view, search or page starts clean,
  // and leaving with unsaved counts asks first
  const listKey = `${view}|${q}|${String(page)}`
  const [draftState, setDraftState] = useState<{ key: string; values: Drafts }>({
    key: listKey,
    values: {},
  })
  const drafts = draftState.key === listKey ? draftState.values : {}
  const setDrafts = (next: Drafts | ((was: Drafts) => Drafts)) => {
    setDraftState((was) => {
      const current = was.key === listKey ? was.values : {}
      return { key: listKey, values: typeof next === "function" ? next(current) : next }
    })
  }
  const locationId = defaults.data?.locationId ?? null
  const items = board.data?.items ?? []
  const shelf = (item: StockItem) => item.levels.find((level) => level.location_id === locationId)
  const changed = items.filter((item) => {
    const text = drafts[item.id]
    return text !== undefined && text !== String(shelf(item)?.stocked_quantity ?? 0)
  })
  const invalid = changed.some((item) => !DIGITS.test(drafts[item.id] ?? ""))
  const history = useRecordWalk(board.data?.items, (item) => item.id)
  // On a phone a tap on a row opens its count in a window, saved at once (adr/0094 §8)
  const phone = useIsMobile()
  const shelfWindow = useRecordWalk(board.data?.items, (item) => item.id)
  const columns = useStockColumns(
    locationId,
    drafts,
    (id, text) => {
      setDrafts((was) => ({ ...was, [id]: text }))
    },
    history.show,
    phone ? shelfWindow.show : undefined
  )
  const setSearch = (next: { q?: string; view?: StockView; page?: number }) => {
    const nextView = next.view ?? view
    void navigate({
      to: "/inventory",
      search: {
        q: (next.q ?? q) || undefined,
        view: nextView === "all" ? undefined : nextView,
        page: next.page && next.page > 1 ? next.page : undefined,
      },
      replace: true,
    })
  }
  const submit = () => {
    if (!locationId) {
      return
    }
    save.mutate(
      {
        locationId,
        edits: changed.map((item) => ({
          inventoryItemId: item.id,
          quantity: Number(drafts[item.id]),
          hasLevel: Boolean(shelf(item)),
        })),
      },
      {
        onSuccess: () => {
          setDrafts({})
          toast.success(t("inventory.saved", { count: changed.length }))
        },
        onError: (failure) => toast.error(errorText(t, failure)),
      }
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <LeaveGuard when={changed.length > 0 && !save.isPending} />
      <PageHeader title={t("nav.inventory")} description={t("inventory.description")} />
      {defaults.isSuccess && !locationId ? <NoLocationNotice /> : null}
      <section className="overflow-hidden rounded-lg border bg-card shadow-card">
        <FilterTabs
          label={t("inventory.views")}
          value={view}
          onChange={(next) => {
            setSearch({ view: next, page: 1 })
          }}
          tabs={STOCK_VIEWS.map((key) => ({
            key,
            label: t(`inventory.tabs.${key}`),
            count: board.data?.counts[key],
          }))}
        />
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
          <SearchWithScan
            className="sm:max-w-sm"
            onScan={(code) => {
              setSearch({ q: code, page: 1 })
            }}
          >
            <SearchInput
              value={q}
              placeholder={t("inventory.search")}
              onChange={(text) => {
                setSearch({ q: text, page: 1 })
              }}
            />
          </SearchWithScan>
          {changed.length > 0 ? (
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                disabled={save.isPending}
                onClick={() => {
                  setDrafts({})
                }}
              >
                {t("common.reset")}
              </Button>
              <Button
                size="sm"
                disabled={save.isPending || invalid || !locationId}
                onClick={submit}
              >
                {save.isPending ? <Loader2 className="animate-spin" /> : null}
                {t("inventory.save", { count: changed.length })}
              </Button>
            </div>
          ) : null}
        </div>
        {board.isError ? (
          <div className="px-5 pb-5">
            <ErrorState text={errorText(t, board.error)} onRetry={() => void board.refetch()} />
          </div>
        ) : (
          <>
            <DataTable
              columns={columns}
              rows={board.data?.items}
              rowKey={(item) => item.id}
              loading={board.isPending}
              stale={board.isPlaceholderData}
              {...(phone ? { onRowClick: shelfWindow.show } : {})}
              empty={
                <div className="flex flex-col items-center gap-3 text-center">
                  <PackageSearch className="size-8 text-muted-foreground" aria-hidden="true" />
                  <p className="text-sm text-muted-foreground">
                    {q ? t("inventory.noMatch") : t(`inventory.empty.${view}`)}
                  </p>
                </div>
              }
            />
            {board.data && board.data.count > 0 ? (
              <Pagination
                page={page}
                pageSize={STOCK_PAGE_SIZE}
                count={board.data.count}
                onPageChange={(next) => {
                  setSearch({ page: next + 1 })
                }}
              />
            ) : null}
          </>
        )}
      </section>
      <p className="text-xs text-muted-foreground">{t("inventory.note")}</p>
      <StockHistoryDialog item={history.open} steps={history.steps} onClose={history.close} />
      <ShelfDialog
        item={shelfWindow.open}
        steps={shelfWindow.steps}
        locationId={locationId}
        draft={shelfWindow.open ? drafts[shelfWindow.open.id] : undefined}
        onSaved={(id) => {
          setDrafts((was) => Object.fromEntries(Object.entries(was).filter(([key]) => key !== id)))
        }}
        onClose={shelfWindow.close}
      />
    </div>
  )
}
