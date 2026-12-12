import { Download, List, Table2 } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { Button } from "@qticaret/admin-ui/ui/button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@qticaret/admin-ui/ui/table"
import { downloadCsv } from "@/lib/csv"
import type { Column, Row } from "../api/types"
import { BlockCard } from "./block-card"
import { csvName, csvRows, distinctColumns, formatCell, isNumeric, repeatsInRow } from "./format"
import { StatTiles } from "./rich/kpi-tiles"
import { RankedList } from "./rich/ranked-list"
import { rankedOf, tilesOf } from "./rich/shape"

interface DataTableProps {
  title: string
  columns: Column[]
  rows: Row[]
  currency?: string | undefined
}

/**
 * The rows alone: numbers to the right in tabular figures, the table
 * scrolling sideways in its box. A column repeating another is left out,
 * and a word repeating its row's earlier one is shown once.
 */
export function BlockRows({
  title,
  columns: given,
  rows,
  currency,
  bare = false,
}: DataTableProps & { bare?: boolean }) {
  const { t } = useTranslation()
  const columns = distinctColumns(given, rows)
  return (
    <div className={cn(!bare && "rounded-md border")}>
      <Table aria-label={title}>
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
            <TableRow key={index}>
              {columns.map((column, at) => (
                <TableCell
                  key={column.key}
                  // A name wraps, the number beside it stays in view: one long product name
                  // ran past a phone's edge, cut with nothing to say it scrolls (2026-12-12)
                  className={cn(
                    "px-3",
                    isNumeric(column.format)
                      ? "tabular text-right"
                      : "min-w-32 whitespace-normal break-words"
                  )}
                >
                  {repeatsInRow(columns, row, at)
                    ? null
                    : formatCell(row[column.key] ?? null, column.format, currency)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

/** A small "CSV indir": the block's rows saved in the browser, nothing asked of the server. */
export function CsvButton({ title, columns, rows }: Omit<DataTableProps, "currency">) {
  const { t } = useTranslation()
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      className="text-muted-foreground"
      disabled={rows.length === 0}
      onClick={() => {
        downloadCsv(csvName(title), csvRows(columns, rows))
      }}
    >
      <Download aria-hidden="true" />
      {t("ai.chat.csv")}
    </Button>
  )
}

/**
 * A table of a reply, drawn by what it holds: a single row of numbers as
 * tiles, named things with a number as a ranked list (with "Tablo olarak"
 * for the grid), anything else as the table; the CSV of it either way.
 */
export function TableBlockView({ title, columns, rows, currency }: DataTableProps) {
  const { t } = useTranslation()
  const [grid, setGrid] = useState(false)
  // Drawn without a column that repeats another; the CSV keeps every column
  const block = { type: "table" as const, title, columns: distinctColumns(columns, rows), rows }
  const tiles = tilesOf(block)
  const ranked = rankedOf(block)
  const csv = <CsvButton title={title} columns={columns} rows={rows} />
  const [only] = rows
  if (tiles && only) {
    return (
      <BlockCard title={title} actions={csv}>
        <StatTiles columns={tiles} row={only} currency={currency} />
      </BlockCard>
    )
  }
  return (
    <BlockCard
      title={title}
      flush
      actions={
        <>
          {ranked ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="text-muted-foreground"
              aria-pressed={grid}
              onClick={() => {
                setGrid((now) => !now)
              }}
            >
              {grid ? <List aria-hidden="true" /> : <Table2 aria-hidden="true" />}
              {t(grid ? "ai.chat.rich.asList" : "ai.chat.rich.asTable")}
            </Button>
          ) : null}
          {csv}
        </>
      }
    >
      {ranked && !grid ? (
        <RankedList label={title} shape={ranked} rows={rows} currency={currency} />
      ) : (
        <BlockRows title={title} columns={columns} rows={rows} currency={currency} bare />
      )}
    </BlockCard>
  )
}
