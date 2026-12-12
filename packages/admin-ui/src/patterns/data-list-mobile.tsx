import type { ReactNode } from "react"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import type { LoadMore } from "../hooks/use-phone-list"
import { ADMIN_UI_NS } from "../i18n"
import { Button } from "../ui/button"
import { Skeleton } from "../ui/skeleton"
import { cn } from "../lib/utils"
import type { Column, RowSelection } from "./data-table"
import { MobileRow } from "./mobile-row"
import type { SwipeAction } from "./mobile-row"
import { setSelectMode, useSelectableList } from "../hooks/use-select-mode"

/** Skeleton rows wait this long: a quick answer never flashes them (spec §5). */
const SKELETON_DELAY_MS = 200

interface MobileListProps<T> {
  columns: Column<T>[]
  rows: T[] | undefined
  rowKey: (row: T) => string
  onRowClick?: ((row: T) => void) | undefined
  loading?: boolean | undefined
  stale?: boolean | undefined
  empty: ReactNode
  /** The row's own drawing; without it the row is built from the columns' `mobile` parts. */
  mobileRow?: ((row: T) => ReactNode) | undefined
  /** A heading over each run of rows with the same one (a chronological list's day). */
  mobileGroup?: ((row: T) => string) | undefined
  /** Grouped cards on the page's ground, the list's own card dropped (the main lists). */
  inset?: boolean | undefined
  more?: LoadMore | undefined
  /** Picking several: a long press starts it, then a tap picks (spec §5); no checkboxes. */
  selection?: RowSelection<T> | undefined
  /** The actions behind a row, shown by dragging it left. */
  swipe?: ((row: T) => SwipeAction[]) | undefined
}

/** Whether `on` has held for the delay: false again as soon as it drops. */
function useDelayed(on: boolean, delay: number): boolean {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    if (!on) {
      return undefined
    }
    const timer = window.setTimeout(() => {
      setShown(true)
    }, delay)
    return () => {
      window.clearTimeout(timer)
      setShown(false)
    }
  }, [on, delay])
  return on && shown
}

// A column the table hides below a breakpoint (`hidden sm:table-cell`): on a phone it is not
// there, its fact is drawn elsewhere in the row (one state shown twice, the owner 2026-12-12)
const HIDDEN_ON_PHONE = /(^|\s)hidden(\s|$)/

/** The columns' parts by role: a column's own `mobile`, else the name column, the next, the amount. */
function partsOf<T>(columns: Column<T>[]) {
  const shown = columns.filter(
    (column) =>
      column.mobile !== false &&
      (column.mobile !== undefined || !HIDDEN_ON_PHONE.test(column.className ?? ""))
  )
  const role = (name: "title" | "subtitle" | "trailing" | "status") =>
    shown.find((column) => column.mobile === name)
  const title = role("title") ?? shown.find((column) => column.fill) ?? shown[0]
  const trailing = role("trailing") ?? shown.find((column) => column.align === "right")
  const status = role("status")
  const subtitle =
    role("subtitle") ??
    shown.find(
      (column) =>
        column !== title &&
        column !== trailing &&
        column !== status &&
        column.align !== "right" &&
        column.mobile === undefined
    )
  return { title, subtitle, trailing, status }
}

/** A row drawn from the columns: title and a line under it, the amount and the state at the end. */
function FallbackRow<T>({ row, columns }: { row: T; columns: Column<T>[] }) {
  const { title, subtitle, trailing, status } = partsOf(columns)
  return (
    <>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {title ? (
          <div className="min-w-0 truncate text-[15px] font-medium">{title.cell(row)}</div>
        ) : null}
        {subtitle ? (
          <div className="min-w-0 truncate text-[13px] text-muted-foreground">
            {subtitle.cell(row)}
          </div>
        ) : null}
      </div>
      {trailing || status ? (
        <div className="flex shrink-0 flex-col items-end gap-1 text-right">
          {trailing ? (
            <div className="tabular text-[15px] font-medium">{trailing.cell(row)}</div>
          ) : null}
          {status ? <div>{status.cell(row)}</div> : null}
        </div>
      ) : null}
    </>
  )
}

/** Loads the next page as the list's end comes near; the button stays for a scroll that never ends. */
function MoreFoot({ more }: { more: LoadMore }) {
  const { t } = useTranslation(ADMIN_UI_NS)
  const end = useRef<HTMLDivElement>(null)
  const { hasMore, loading, onLoadMore } = more
  useEffect(() => {
    const node = end.current
    if (!node || !hasMore || loading || typeof IntersectionObserver === "undefined") {
      return undefined
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          onLoadMore()
        }
      },
      { rootMargin: "0px 0px 400px 0px" }
    )
    observer.observe(node)
    return () => {
      observer.disconnect()
    }
  }, [hasMore, loading, onLoadMore])
  if (!hasMore) {
    return null
  }
  return (
    <div ref={end} className="flex justify-center py-2">
      <Button variant="ghost" disabled={loading} onClick={onLoadMore}>
        {loading ? t("list.loadingMore") : t("list.loadMore")}
      </Button>
    </div>
  )
}

/**
 * A list on a phone (spec §5, prototype 02): rows of a title, a line under
 * it and the amount and state at the end, under day headings when the list
 * runs by time; a tap opens the record. Skeleton rows only after 200 ms;
 * the next page comes as the end nears. No checkboxes: picking several
 * starts with a long press (or "Seç" in the top bar), a row's safe actions
 * are behind it, dragged left.
 */
export function MobileList<T>({
  columns,
  rows,
  rowKey,
  onRowClick,
  loading,
  stale,
  empty,
  mobileRow,
  mobileGroup,
  inset,
  more,
  selection,
  swipe,
}: MobileListProps<T>) {
  const { active: picking } = useSelectableList(Boolean(selection), () => {
    if (selection && selection.selected.size > 0) {
      selection.onChange(new Set())
    }
  })
  const toggle = (row: T) => {
    if (!selection) {
      return
    }
    const key = rowKey(row)
    const next = new Set(selection.selected)
    if (next.has(key)) {
      next.delete(key)
    } else {
      next.add(key)
    }
    selection.onChange(next)
  }
  const skeleton = useDelayed(Boolean(loading), SKELETON_DELAY_MS)
  const list = cn("flex flex-col divide-y bg-card", inset && "overflow-hidden rounded-xl border")
  if (loading) {
    return (
      <div data-slot="mobile-list" aria-busy="true" className={cn(inset ? "" : "border-t")}>
        {skeleton ? (
          <ul className={list}>
            {Array.from({ length: 8 }, (_, index) => (
              <li key={index} className="flex min-h-15 items-center gap-3 px-4 py-2.5">
                <div className="flex flex-1 flex-col gap-1.5">
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
                <Skeleton className="h-4 w-14" />
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    )
  }
  if (!rows || rows.length === 0) {
    return (
      <div
        data-slot="mobile-list"
        className={cn("flex grow flex-col justify-center px-5 py-12", inset ? "" : "border-t")}
      >
        {empty}
      </div>
    )
  }
  const groups: { label: string | null; rows: T[] }[] = []
  for (const row of rows) {
    const label = mobileGroup ? mobileGroup(row) : null
    const last = groups[groups.length - 1]
    if (last?.label === label) {
      last.rows.push(row)
    } else {
      groups.push({ label, rows: [row] })
    }
  }
  return (
    <div
      data-slot="mobile-list"
      // Rows kept while the next ones load stand as they are, busy for a screen reader: dimmed and
      // faded back they flickered on every view or page change (the owner, 2026-12-12)
      aria-busy={stale && !more?.loading ? true : undefined}
      className={cn("flex flex-col", inset ? "gap-4" : "border-t")}
    >
      {groups.map((group, index) => (
        <section key={`${group.label ?? ""}-${String(index)}`} className="flex flex-col gap-1.5">
          {group.label ? (
            <h3
              className={cn(
                "text-[13px] font-medium text-muted-foreground",
                inset ? "px-4" : "border-b bg-muted/50 px-4 py-1.5"
              )}
            >
              {group.label}
            </h3>
          ) : null}
          <ul className={list}>
            {group.rows.map((row) => (
              <MobileRow
                key={rowKey(row)}
                onOpen={
                  onRowClick
                    ? () => {
                        onRowClick(row)
                      }
                    : undefined
                }
                picking={picking}
                picked={selection?.selected.has(rowKey(row))}
                onPick={() => {
                  toggle(row)
                }}
                onLongPress={
                  selection
                    ? () => {
                        setSelectMode(true)
                        toggle(row)
                      }
                    : undefined
                }
                actions={swipe?.(row)}
              >
                {mobileRow ? mobileRow(row) : <FallbackRow row={row} columns={columns} />}
              </MobileRow>
            ))}
          </ul>
        </section>
      ))}
      {more ? <MoreFoot more={more} /> : null}
    </div>
  )
}
