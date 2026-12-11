import type { ReactNode } from "react"
import { cn } from "../lib/utils"

export interface FilterTab<K extends string> {
  key: K
  label: string
  count?: number | undefined
}

interface FilterTabsProps<K extends string> {
  tabs: FilterTab<K>[]
  value: K
  onChange: (value: K) => void
  label: string
  /**
   * Controls at the row's right end (a list without a search: its
   * "Filtrele" button). They never squeeze the tabs: on a narrow screen
   * the tabs wrap and the controls stay at the end.
   */
  end?: ReactNode
}

/**
 * Quick views of a list (all, published, drafts…): segmented pill tabs
 * with counts (the 2026-12 look), the chosen one raised on the card's
 * colour, its count in the brand's tint. The tabs wrap on a narrow screen
 * rather than scroll sideways (as PageTabs; the owner, 2026-11-24).
 */
export function FilterTabs<K extends string>({
  tabs,
  value,
  onChange,
  label,
  end,
}: FilterTabsProps<K>) {
  const list = (
    <div
      role="tablist"
      aria-label={label}
      className={cn("flex py-2.5", end ? "min-w-0 flex-1" : "border-b px-3")}
    >
      <div className="inline-flex max-w-full flex-wrap gap-0.5 rounded-lg bg-muted p-[3px]">
        {tabs.map((tab) => {
          const selected = tab.key === value
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => {
                onChange(tab.key)
              }}
              className={cn(
                "flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium transition-colors duration-150",
                selected
                  ? "bg-card text-foreground shadow-xs ring-1 ring-foreground/6"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {tab.label}
              {tab.count !== undefined ? (
                <span
                  className={cn(
                    "grid h-[18px] min-w-[18px] place-items-center rounded-full px-1.5 text-[11px] font-medium tabular-nums",
                    selected
                      ? "bg-brand-soft text-brand-text"
                      : "bg-foreground/6 text-muted-foreground"
                  )}
                >
                  {tab.count}
                </span>
              ) : null}
            </button>
          )
        })}
      </div>
    </div>
  )
  if (!end) {
    return list
  }
  return (
    <div className="flex items-center gap-2 border-b px-3" data-filter-tabs-end="">
      {list}
      <div className="flex shrink-0 items-center gap-2 py-2.5 pr-2">{end}</div>
    </div>
  )
}
