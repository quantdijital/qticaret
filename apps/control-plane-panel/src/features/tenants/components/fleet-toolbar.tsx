import { useTranslation } from "react-i18next"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { SearchInput } from "@qticaret/admin-ui/patterns/search-input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@qticaret/admin-ui/ui/select"
import { SHOP_VIEWS, TENANT_SORTS } from "@/features/tenants/api"
import type { ShopView, TenantSort } from "@/features/tenants/api"

const TONE: Record<ShopView, string> = {
  unhealthy: "bg-destructive",
  overdue: "bg-warning",
  off_target: "bg-warning",
  setup_incomplete: "bg-muted-foreground/60",
  operating: "bg-info",
}

/**
 * The fleet table's toolbar (stage one): the search, the views (a reason
 * to look, each with how many shops it holds; one at a time, pressed
 * again to drop) and the order. One row on a desk, wrapping on a phone.
 */
export function FleetToolbar({
  q,
  view,
  sort,
  counts,
  onChange,
}: {
  q: string
  view: ShopView | undefined
  sort: TenantSort
  counts: Record<ShopView, number> | undefined
  onChange: (next: { q?: string; view?: ShopView | undefined; sort?: TenantSort }) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-3 border-b px-5 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput
          value={q}
          onChange={(next) => {
            onChange({ q: next })
          }}
          placeholder={t("tenants.search")}
          className="min-w-0 flex-[1_1_16rem] sm:max-w-sm"
        />
        <Select
          value={sort}
          onValueChange={(next) => {
            onChange({ sort: next as TenantSort })
          }}
        >
          <SelectTrigger
            aria-label={t("tenants.sort.label")}
            className="h-9 w-auto min-w-44 sm:ml-auto"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            {TENANT_SORTS.map((each) => (
              <SelectItem key={each} value={each}>
                {t(
                  `tenants.sort.${each === "-created" ? "newest" : each === "created" ? "oldest" : each === "name" ? "nameAsc" : "nameDesc"}`
                )}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div role="group" aria-label={t("tenants.views.label")} className="flex flex-wrap gap-1.5">
        {SHOP_VIEWS.map((each) => {
          const count = counts?.[each]
          const pressed = view === each
          return (
            <button
              key={each}
              type="button"
              aria-pressed={pressed}
              onClick={() => {
                onChange({ view: pressed ? undefined : each })
              }}
              className={cn(
                "inline-flex h-8 items-center gap-2 rounded-full border px-3 text-[13px] transition-colors outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                pressed
                  ? "border-foreground/30 bg-accent font-medium text-accent-foreground"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground",
                count === 0 && !pressed && "opacity-60"
              )}
            >
              <span aria-hidden="true" className={cn("size-1.5 rounded-full", TONE[each])} />
              {t(`tenants.views.${each}`)}
              {count !== undefined ? (
                <span className="tabular text-xs font-medium">{formatCount(count)}</span>
              ) : null}
            </button>
          )
        })}
      </div>
    </div>
  )
}
