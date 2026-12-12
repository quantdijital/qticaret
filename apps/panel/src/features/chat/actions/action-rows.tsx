import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { ArrowRight } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { DetailDialog } from "@qticaret/admin-ui/patterns/detail-dialog"
import { Pagination } from "@qticaret/admin-ui/patterns/pagination"
import { ErrorState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@qticaret/admin-ui/ui/table"
import { DialogBody } from "@qticaret/admin-ui/ui/dialog"
import { ROWS_PAGE, getActionResultRows, getActionRows } from "../api/actions"
import type { Column, Row } from "../api/types"
import { cellNumber, formatCell, isNumeric } from "../blocks/format"
import { LINE_WRAP, isExternalTarget } from "./action-kinds"

/**
 * A card's rows: every cell the server's, drawn in its column's format.
 * Where a row has a `before` and an `after`, the change reads at a glance:
 * the old value struck through and muted, the new one in weight; a row
 * that does not change is muted as a whole, its `note` saying why.
 */

const changes = (row: Row): boolean =>
  "before" in row && "after" in row && (row["before"] ?? null) !== (row["after"] ?? null)

function cellClass(column: Column, row: Row, wrap: ReadonlySet<string> | undefined): string {
  const numeric = isNumeric(column.format)
  // A long cell of such a column wraps, never cut: a link's whole address stays on the card
  const wraps =
    wrap?.has(column.key) === true && "min-w-40 whitespace-normal [overflow-wrap:anywhere]"
  const off = column.key === "target" && isExternalTarget(row[column.key])
  const own = cn(numeric && "tabular text-right", wraps, off && "font-medium text-warning-text")
  if (!changes(row)) {
    return own
  }
  return cn(
    own,
    column.key === "before" && "text-muted-foreground line-through decoration-muted-foreground/60",
    column.key === "after" && "font-semibold text-foreground"
  )
}

const signed = new Intl.NumberFormat("tr-TR", {
  style: "percent",
  maximumFractionDigits: 1,
  signDisplay: "exceptZero",
})

/**
 * A changing row's new value: an arrow from the old one, and for a
 * number its change in percent ("+%10"), so the size of a change reads
 * without working it out.
 */
function AfterCell({
  column,
  row,
  currency,
}: {
  column: Column
  row: Row
  currency?: string | undefined
}) {
  const before = cellNumber(row["before"] ?? null)
  const after = cellNumber(row["after"] ?? null)
  const change =
    isNumeric(column.format) && before !== null && after !== null && before !== 0
      ? signed.format((after - before) / Math.abs(before))
      : null
  return (
    <span className="inline-flex items-center gap-1.5">
      <ArrowRight aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
      {formatCell(row[column.key] ?? null, column.format, currency)}
      {change === null ? null : (
        <span className="text-xs font-medium text-muted-foreground">({change})</span>
      )}
    </span>
  )
}

interface ActionRowsTableProps {
  label: string
  columns: Column[]
  rows: Row[]
  currency?: string | undefined
  /** The columns whose long cells wrap instead of running on (a kind's own; none by default). */
  wrap?: ReadonlySet<string> | undefined
}

export function ActionRowsTable({ label, columns, rows, currency, wrap }: ActionRowsTableProps) {
  const { t } = useTranslation()
  return (
    <Table aria-label={label}>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          {columns.map((column) => (
            <TableHead
              key={column.key}
              scope="col"
              className={cn(
                "px-3 text-[13px] text-muted-foreground",
                isNumeric(column.format) && "text-right"
              )}
            >
              {column.label}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.length === 0 ? (
          <TableRow className="hover:bg-transparent">
            <TableCell colSpan={columns.length} className="px-3 text-muted-foreground">
              {t("ai.chat.tableEmpty")}
            </TableCell>
          </TableRow>
        ) : null}
        {rows.map((row, index) => (
          <TableRow
            key={index}
            data-changes={changes(row) ? "" : undefined}
            className={cn(!changes(row) && "before" in row && "text-muted-foreground")}
          >
            {columns.map((column) => (
              <TableCell key={column.key} className={cn("px-3", cellClass(column, row, wrap))}>
                {column.key === "after" && changes(row) ? (
                  <AfterCell column={column} row={row} currency={currency} />
                ) : (
                  formatCell(row[column.key] ?? null, column.format, currency)
                )}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

interface ActionRowsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  actionId: string
  title: string
  /** The rows the card holds in all, as it says; the route's count wins once read. */
  total: number
  /** "result": the texts its run wrote (`rows?part=result`); the preview's rows otherwise. */
  part?: "table" | "result"
  /** The columns whose long cells wrap. */
  wrap?: ReadonlySet<string> | undefined
}

/** "Tümünü gör": every row of the card, a page of 50 at a time from the rows route. */
export function ActionRowsDialog({
  open,
  onOpenChange,
  actionId,
  title,
  total,
  part = "table",
  wrap,
}: ActionRowsDialogProps) {
  const { t } = useTranslation()
  const [page, setPage] = useState(0)
  const rows = useQuery({
    queryKey: ["ai-chat", "action-rows", actionId, part, page],
    queryFn: () =>
      part === "result"
        ? getActionResultRows(actionId, page * ROWS_PAGE)
        : getActionRows(actionId, page * ROWS_PAGE),
    enabled: open,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
    retry: false,
  })
  const count = rows.data?.count ?? total
  return (
    <DetailDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("ai.chat.action.rowsTitle", { title })}
      size="xl"
      pane
    >
      <DialogBody list>
        {rows.isPending ? (
          <div role="status" aria-label={t("ai.chat.action.rowsLoading")}>
            <LoadingRows rows={5} />
          </div>
        ) : rows.isError ? (
          <ErrorState
            text={t("ai.chat.action.rowsError")}
            onRetry={() => {
              void rows.refetch()
            }}
          />
        ) : (
          <div className="overflow-hidden rounded-md border">
            <ActionRowsTable
              label={title}
              columns={rows.data.columns}
              rows={rows.data.rows}
              currency={rows.data.currency}
              wrap={part === "result" ? LINE_WRAP : wrap}
            />
            {count > ROWS_PAGE ? (
              <Pagination
                page={page}
                pageSize={ROWS_PAGE}
                count={count}
                onPageChange={(next) => {
                  setPage(Math.max(0, Math.min(next, Math.ceil(count / ROWS_PAGE) - 1)))
                }}
              />
            ) : null}
          </div>
        )}
      </DialogBody>
    </DetailDialog>
  )
}
