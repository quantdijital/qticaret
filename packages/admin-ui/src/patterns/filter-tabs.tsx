import { ChevronDown } from "lucide-react"
import { useState } from "react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { useIsMobile } from "../hooks/use-mobile"
import { ADMIN_UI_NS } from "../i18n"
import { Button } from "../ui/button"
import { cn } from "../lib/utils"
import { ActionSheet } from "./action-sheet"
import { inlineCount } from "./filter-tabs-fit"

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
  /**
   * A phone's views (spec §5): one full-width segmented control; the rest
   * of the tabs are the list's filter sheet's to offer. Without it a phone
   * shows all the tabs in the control, past four the rest behind "Diğer".
   */
  segments?: FilterTab<K>[] | undefined
}

const SEGMENT =
  "flex h-8 min-w-0 flex-auto items-center justify-center gap-1 rounded-md px-2 text-[13px] font-medium whitespace-nowrap transition-colors duration-150"
const SEGMENT_ON = "bg-card text-foreground shadow-xs ring-1 ring-foreground/6"

/**
 * The phone's views: one full-width control on one row (spec §5). Each
 * segment as wide as its name needs, the room left shared out, so a long
 * name is not cut while a short one has room to spare. With more views (or
 * longer names) than fit, the last place is "Diğer" (or the chosen one's
 * name) and opens the rest in a sheet; the control never wraps nor scrolls
 * sideways.
 */
function Segments<K extends string>({
  segments,
  value,
  onChange,
  label,
}: {
  segments: FilterTab<K>[]
  value: K
  onChange: (value: K) => void
  label: string
}) {
  const { t } = useTranslation(ADMIN_UI_NS)
  const [open, setOpen] = useState(false)
  const more = t("list.moreViews")
  const count = inlineCount(
    segments.map((segment) => segment.label),
    more
  )
  const folded = count < segments.length
  const inline = segments.slice(0, count)
  const rest = segments.slice(count)
  const chosenInRest = rest.find((segment) => segment.key === value)
  return (
    <div className="border-b px-4 py-2.5" data-filter-segments="">
      <div role="tablist" aria-label={label} className="flex gap-0.5 rounded-lg bg-muted p-[3px]">
        {inline.map((segment) => {
          const selected = segment.key === value
          return (
            <button
              key={segment.key}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => {
                onChange(segment.key)
              }}
              className={cn(SEGMENT, selected ? SEGMENT_ON : "text-muted-foreground")}
            >
              <span className="truncate">{segment.label}</span>
            </button>
          )
        })}
        {folded ? (
          <button
            type="button"
            role="tab"
            aria-selected={chosenInRest !== undefined}
            aria-haspopup="dialog"
            onClick={() => {
              setOpen(true)
            }}
            className={cn(SEGMENT, chosenInRest ? SEGMENT_ON : "text-muted-foreground")}
          >
            <span className="truncate">{chosenInRest?.label ?? more}</span>
            <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
          </button>
        ) : null}
      </div>
      {folded ? (
        <ActionSheet open={open} onOpenChange={setOpen} title={label}>
          {rest.map((segment) => (
            <Button
              key={segment.key}
              type="button"
              variant={segment.key === value ? "secondary" : "ghost"}
              aria-pressed={segment.key === value}
              onClick={() => {
                setOpen(false)
                onChange(segment.key)
              }}
            >
              <span className="flex-1 text-left">{segment.label}</span>
              {segment.count !== undefined ? (
                <span className="text-sm text-muted-foreground tabular-nums">{segment.count}</span>
              ) : null}
            </Button>
          ))}
        </ActionSheet>
      ) : null}
    </div>
  )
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
  segments,
}: FilterTabsProps<K>) {
  const phone = useIsMobile()
  if (phone && !end) {
    return <Segments segments={segments ?? tabs} value={value} onChange={onChange} label={label} />
  }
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
                    // Read at 11 px on the grey track: the plain text colours on a plain surface
                    // (a tint under muted or brand text fell below AA, dark and light)
                    selected ? "bg-muted text-foreground" : "bg-card text-muted-foreground"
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
