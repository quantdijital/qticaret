import { Download } from "lucide-react"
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
import { csvName, csvRows, formatCell, isNumeric } from "./format"

interface DataTableProps {
  title: string
  columns: Column[]
  rows: Row[]
  currency?: string | undefined
}

/** The rows alone: numbers to the right in tabular figures, the table scrolling sideways in its box. */
export function BlockRows({ title, columns, rows, currency }: DataTableProps) {
  const { t } = useTranslation()
  return (
    <div className="rounded-md border">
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
              {columns.map((column) => (
                <TableCell
                  key={column.key}
                  className={cn("px-3", isNumeric(column.format) && "tabular text-right")}
                >
                  {formatCell(row[column.key] ?? null, column.format, currency)}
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

/** A table of a reply: its title, its rows, and the CSV of them. */
export function TableBlockView({ title, columns, rows, currency }: DataTableProps) {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <div className="flex items-center gap-2">
        <h3 className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</h3>
        <CsvButton title={title} columns={columns} rows={rows} />
      </div>
      <BlockRows title={title} columns={columns} rows={rows} currency={currency} />
    </section>
  )
}
