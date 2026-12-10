import { Fragment, useId } from "react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { ADMIN_UI_NS } from "../i18n"
import { Checkbox } from "../ui/checkbox"
import { Skeleton } from "../ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table"
import { cn } from "../lib/utils"
import { RowToggle, detailId, rowKeys } from "./row-expansion"
import type { RowExpansion } from "./row-expansion"

export type { RowExpansion } from "./row-expansion"

export interface Column<T> {
  key: string
  header: ReactNode
  cell: (row: T) => ReactNode
  /** Right-aligned for amounts and counts. */
  align?: "left" | "right"
  /** Hidden below a width, e.g. "hidden md:table-cell". */
  className?: string
  /**
   * The record's name column: it takes the room the others leave (at
   * least 12rem) and its long text is cut short (`truncate` inside it)
   * instead of widening the table past its card.
   */
  fill?: boolean
}

// `max-w-0` lets a cell shrink below its text; `w-full` gives it what the others leave
const FILL = "w-full min-w-48 max-w-0"

/** Rows picked for a bulk action; they stay picked across pages. */
export interface RowSelection<T> {
  selected: ReadonlySet<string>
  onChange: (next: Set<string>) => void
  /** What a row's checkbox is called for screen readers (its record's name). */
  rowLabel: (row: T) => string
}

interface DataTableProps<T> {
  columns: Column<T>[]
  rows: T[] | undefined
  rowKey: (row: T) => string
  /** The whole row opens the record; the primary cell carries a real link for keyboards. */
  onRowClick?: (row: T) => void
  loading?: boolean
  empty: ReactNode
  /** Dimmed while the next page loads (the frame stays). */
  stale?: boolean
  /** A checkbox per row, and one for the page, in a first column. */
  selection?: RowSelection<T>
  /**
   * Rows open in place, one at a time, under themselves (docs/18 §7): a
   * toggle at the row's end, the row's click toggles too, `j`/`k` move.
   * Without it the table is as it always was.
   */
  expansion?: RowExpansion<T>
}

function PageCheckbox<T>({
  rows,
  rowKey,
  selection,
}: {
  rows: T[]
  rowKey: (row: T) => string
  selection: RowSelection<T>
}) {
  const { t } = useTranslation(ADMIN_UI_NS)
  const keys = rows.map(rowKey)
  const picked = keys.filter((key) => selection.selected.has(key)).length
  return (
    <Checkbox
      aria-label={t("list.selectPage")}
      disabled={keys.length === 0}
      checked={picked === 0 ? false : picked === keys.length ? true : "indeterminate"}
      onCheckedChange={(checked) => {
        const next = new Set(selection.selected)
        for (const key of keys) {
          if (checked === true) {
            next.add(key)
          } else {
            next.delete(key)
          }
        }
        selection.onChange(next)
      }}
    />
  )
}

function RowCheckbox<T>({
  row,
  rowKey,
  selection,
}: {
  row: T
  rowKey: (row: T) => string
  selection: RowSelection<T>
}) {
  const { t } = useTranslation(ADMIN_UI_NS)
  const key = rowKey(row)
  return (
    <Checkbox
      aria-label={t("list.selectRow", { name: selection.rowLabel(row) })}
      checked={selection.selected.has(key)}
      // The row opens its record; the box only picks it
      onClick={(event) => {
        event.stopPropagation()
      }}
      onCheckedChange={(checked) => {
        const next = new Set(selection.selected)
        if (checked === true) {
          next.add(key)
        } else {
          next.delete(key)
        }
        selection.onChange(next)
      }}
    />
  )
}

/**
 * A list of records (docs/18 §7 DataTable): sticky header, comfortable rows
 * from the density token, right-aligned numbers, skeleton rows while
 * loading and an empty state. Paging, search and filters live above it.
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  onRowClick,
  loading,
  empty,
  stale,
  selection,
  expansion,
}: DataTableProps<T>) {
  const scope = useId()
  const align = (column: Column<T>) => (column.align === "right" ? "text-right" : "")
  // With checkboxes, they take the first column's inset
  const pad = (index: number) =>
    index === 0 && !selection ? "pl-5" : index === columns.length - 1 && !expansion ? "pr-5" : ""
  const boxCell = "w-10 pr-0 pl-5"
  const toggleCell = "w-12 pr-3 pl-0 text-right"
  const width = columns.length + (selection ? 1 : 0) + (expansion ? 1 : 0)
  const opens = (row: T) => expansion !== undefined && (expansion.canOpen?.(row) ?? true)
  return (
    <div
      className={cn("transition-opacity", stale && "opacity-60")}
      onKeyDown={
        expansion
          ? (event) => {
              rowKeys(event, rows ?? [], rowKey, expansion)
            }
          : undefined
      }
    >
      <Table>
        <TableHeader className="sticky top-0 z-10 bg-card">
          <TableRow className="hover:bg-transparent">
            {selection ? (
              <TableHead className={boxCell}>
                <PageCheckbox rows={rows ?? []} rowKey={rowKey} selection={selection} />
              </TableHead>
            ) : null}
            {columns.map((column, index) => (
              <TableHead
                key={column.key}
                className={cn(
                  "h-10 text-xs font-medium text-muted-foreground",
                  align(column),
                  pad(index),
                  column.fill && FILL,
                  column.className
                )}
              >
                {column.header}
              </TableHead>
            ))}
            {expansion ? <TableHead className={toggleCell} /> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading
            ? Array.from({ length: 8 }, (_, row) => (
                <TableRow key={row}>
                  {selection ? <TableCell className={boxCell} /> : null}
                  {columns.map((column, index) => (
                    <TableCell
                      key={column.key}
                      className={cn(pad(index), column.fill && FILL, column.className)}
                    >
                      <Skeleton className="h-5 w-full max-w-40" />
                    </TableCell>
                  ))}
                  {expansion ? <TableCell className={toggleCell} /> : null}
                </TableRow>
              ))
            : rows?.map((row) => {
                const key = rowKey(row)
                const open = expansion?.open === key
                const toggles = opens(row)
                const toggle = () => {
                  expansion?.onOpenChange(open ? null : key)
                }
                const click = onRowClick
                  ? () => {
                      onRowClick(row)
                    }
                  : toggles
                    ? toggle
                    : undefined
                return (
                  <Fragment key={key}>
                    <TableRow
                      onClick={click}
                      data-row-key={expansion ? key : undefined}
                      data-state={selection?.selected.has(key) || open ? "selected" : undefined}
                      className={cn(
                        "h-[var(--row-height)]",
                        click && "cursor-pointer",
                        open && "border-b-0"
                      )}
                    >
                      {selection ? (
                        <TableCell className={boxCell}>
                          <RowCheckbox row={row} rowKey={rowKey} selection={selection} />
                        </TableCell>
                      ) : null}
                      {columns.map((column, index) => (
                        <TableCell
                          key={column.key}
                          className={cn(
                            align(column),
                            pad(index),
                            column.fill && FILL,
                            column.className
                          )}
                        >
                          {column.cell(row)}
                        </TableCell>
                      ))}
                      {expansion ? (
                        <TableCell className={toggleCell}>
                          {toggles ? (
                            <RowToggle
                              open={open}
                              controls={detailId(scope, key)}
                              label={expansion.rowLabel(row)}
                              onToggle={toggle}
                            />
                          ) : null}
                        </TableCell>
                      ) : null}
                    </TableRow>
                    {expansion && open ? (
                      <TableRow
                        id={detailId(scope, key)}
                        data-slot="row-detail"
                        className="bg-muted/30 hover:bg-muted/30"
                      >
                        <TableCell colSpan={width} className="px-5 pt-1 pb-5 whitespace-normal">
                          {expansion.render(row)}
                        </TableCell>
                      </TableRow>
                    ) : null}
                  </Fragment>
                )
              })}
        </TableBody>
      </Table>
      {!loading && rows?.length === 0 ? <div className="border-t px-5 py-12">{empty}</div> : null}
    </div>
  )
}
