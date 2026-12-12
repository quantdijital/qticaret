import {
  formatBucket,
  formatCompactMoney,
  formatCompactNumber,
  formatCount,
  formatDate,
  formatDateTime,
  formatMoney,
} from "@qticaret/admin-ui/lib/format"
import type { Cell, CellFormat, Column, Row } from "../api/types"

/**
 * A block's cells in the panel's own formats, the ones the report pages
 * use: money with the block's currency, counts, a percentage given as
 * 0–100 (12.5 → %12,5), a date in the shop's locale.
 */

const EMPTY = "—"
const DAY = /^\d{4}-\d{2}-\d{2}$/

const percent = new Intl.NumberFormat("tr-TR", { style: "percent", maximumFractionDigits: 1 })
const decimal = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 })

const numberOf = (value: Cell): number | null => {
  if (typeof value === "number") {
    return value
  }
  if (typeof value !== "string" || value.trim() === "") {
    return null
  }
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

const validDate = (value: string) => !Number.isNaN(new Date(value).getTime())

/** A number in a column's format: the tooltip's and the table's full value. */
export function formatNumber(value: number, format: CellFormat, currency?: string): string {
  if (format === "money" && currency) {
    return formatMoney(value, currency)
  }
  if (format === "percent") {
    return percent.format(value / 100)
  }
  return decimal.format(value)
}

/** A number for an axis: ₺1,3 B, 12 B, %12. */
export function formatAxis(value: number, format: CellFormat, currency?: string): string {
  if (format === "money" && currency) {
    return formatCompactMoney(value, currency)
  }
  if (format === "percent") {
    return percent.format(value / 100)
  }
  return Math.abs(value) >= 10_000 ? formatCompactNumber(value) : formatCount(value)
}

/** A cell as the table shows it. */
export function formatCell(value: Cell, format: CellFormat, currency?: string): string {
  if (value === null || value === "") {
    return EMPTY
  }
  if (format === "date") {
    const text = String(value)
    if (!validDate(text)) {
      return text
    }
    return DAY.test(text) ? formatDate(text) : formatDateTime(text)
  }
  if (format === "text") {
    return String(value)
  }
  const number = numberOf(value)
  return number === null ? String(value) : formatNumber(number, format, currency)
}

/** A category of a chart's axis: a day as "3 Ara", anything else as written. */
export function formatCategory(value: Cell, format: CellFormat): string {
  if (value === null) {
    return EMPTY
  }
  const text = String(value)
  return format === "date" && validDate(text) ? formatBucket(text, "day") : text
}

export const isNumeric = (format: CellFormat): boolean =>
  format === "number" || format === "money" || format === "percent"

/** A cell's number for a chart's mark; none for text or an empty cell. */
export const cellNumber = numberOf

/** The block's rows for a CSV: the headings, then numbers as numbers and the rest as written. */
export function csvRows(columns: readonly Column[], rows: readonly Row[]): Cell[][] {
  return [
    columns.map((column) => column.label),
    ...rows.map((row) =>
      columns.map((column) => {
        const value = row[column.key] ?? null
        return isNumeric(column.format) ? (numberOf(value) ?? value) : value
      })
    ),
  ]
}

/** A file name from a block's title: letters, digits and dashes only. */
export function csvName(title: string): string {
  const slug = title
    .toLocaleLowerCase("tr-TR")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
  return `${slug || "tablo"}.csv`
}

const shownText = (value: Cell | undefined): string =>
  value === null || value === undefined ? "" : String(value).trim()

/**
 * The columns worth drawing: one whose value equals an earlier column's on
 * every row (a variant titled as its product, on real data) is left out.
 * The CSV keeps them all.
 */
export function distinctColumns(columns: readonly Column[], rows: readonly Row[]): Column[] {
  if (rows.length === 0) {
    return [...columns]
  }
  const same = (one: Column, other: Column) =>
    rows.every((row) => shownText(row[one.key]) === shownText(row[other.key]))
  return columns.filter(
    (column, index) => !columns.slice(0, index).some((earlier) => same(earlier, column))
  )
}

/**
 * Whether a word cell only repeats, in its own row, an earlier word
 * column's value (a variant named as its product): it is shown once.
 */
export function repeatsInRow(columns: readonly Column[], row: Row, index: number): boolean {
  const column = columns[index]
  if (column === undefined || isNumeric(column.format)) {
    return false
  }
  const text = shownText(row[column.key])
  return (
    text !== "" &&
    columns
      .slice(0, index)
      .some((earlier) => !isNumeric(earlier.format) && shownText(row[earlier.key]) === text)
  )
}
