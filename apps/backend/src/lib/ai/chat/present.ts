import type { AssistantLocale } from "../assistant/tools/types"
import { CHAT_CAPS, titleOf } from "./blocks"
import type { Cell, ChartBlock, ChartKind, Column, Row, TableBlock } from "./blocks"
import type { Dataset } from "./datasets"

/**
 * A table or a chart built from a turn's stored data (adr/0093 §3): the
 * model names the data, the columns and a title; every number comes from
 * the dataset. What it names wrong is answered with a code and what it
 * could have named, so it can ask again.
 */

export type Built<Block> =
  | { ok: true; block: Block; note?: Record<string, unknown> }
  | { ok: false; error: string; detail: Record<string, unknown> }

const NUMERIC = new Set(["number", "money", "percent"])

const OTHER: Readonly<Record<AssistantLocale, string>> = { tr: "Diğer", en: "Other" }

function pick(
  dataset: Dataset,
  keys: readonly string[]
): { columns: Column[] } | { unknown: string[] } {
  const byKey = new Map(dataset.columns.map((column) => [column.key, column]))
  const unknown = keys.filter((key) => !byKey.has(key))
  if (unknown.length > 0) {
    return { unknown }
  }
  return { columns: [...new Set(keys)].flatMap((key) => byKey.get(key) ?? []) }
}

const unknownColumns = (dataset: Dataset, unknown: string[]) => ({
  ok: false as const,
  error: "unknown_column",
  detail: { unknown, columns: dataset.columns.map((column) => column.key) },
})

const rowsOf = (dataset: Dataset, columns: readonly Column[], rows: readonly Row[]): Row[] =>
  rows.map((row) =>
    Object.fromEntries(columns.map((column) => [column.key, row[column.key] ?? null]))
  )

const currencyOf = (dataset: Dataset, columns: readonly Column[]) =>
  dataset.currency !== undefined && columns.some((column) => column.format === "money")
    ? { currency: dataset.currency }
    : {}

export interface TableRequest {
  title: string
  columns?: readonly string[] | undefined
  limit?: number | undefined
}

export function buildTable(dataset: Dataset, request: TableRequest): Built<TableBlock> {
  const keys =
    request.columns === undefined || request.columns.length === 0
      ? dataset.columns.slice(0, CHAT_CAPS.tableColumns).map((column) => column.key)
      : request.columns
  const picked = pick(dataset, keys)
  if ("unknown" in picked) {
    return unknownColumns(dataset, picked.unknown)
  }
  const columns = picked.columns.slice(0, CHAT_CAPS.tableColumns)
  const limit = Math.min(request.limit ?? CHAT_CAPS.tableRows, CHAT_CAPS.tableRows)
  if (dataset.rows.length === 0) {
    return { ok: false, error: "no_rows", detail: {} }
  }
  const rows = rowsOf(dataset, columns, dataset.rows.slice(0, limit))
  return {
    ok: true,
    block: {
      type: "table",
      title: titleOf(request.title),
      columns,
      rows,
      ...currencyOf(dataset, columns),
    },
    note: { rows: rows.length, of: dataset.rows.length },
  }
}

const numberOf = (cell: Cell | undefined): number => (typeof cell === "number" ? cell : 0)

/** The largest slices, the rest summed under "Diğer". */
function pieRows(rows: readonly Row[], x: Column, value: Column, locale: AssistantLocale): Row[] {
  const positive = rows
    .filter((row) => numberOf(row[value.key]) > 0)
    .sort((a, b) => numberOf(b[value.key]) - numberOf(a[value.key]))
  if (positive.length <= CHAT_CAPS.pieSlices) {
    return positive
  }
  const kept = positive.slice(0, CHAT_CAPS.pieSlices - 1)
  const rest = positive
    .slice(CHAT_CAPS.pieSlices - 1)
    .reduce((sum, row) => sum + numberOf(row[value.key]), 0)
  return [...kept, { [x.key]: OTHER[locale], [value.key]: Math.round(rest * 100) / 100 }]
}

/**
 * More points than a chart holds are grouped in runs of the same length:
 * amounts and counts summed, percentages averaged, each group under its
 * first row's x.
 */
function grouped(rows: readonly Row[], x: Column, series: readonly Column[], size: number): Row[] {
  const groups: Row[] = []
  for (let start = 0; start < rows.length; start += size) {
    const run = rows.slice(start, start + size)
    const group: Row = { [x.key]: run[0]?.[x.key] ?? null }
    for (const column of series) {
      const sum = run.reduce((total, row) => total + numberOf(row[column.key]), 0)
      const value = column.format === "percent" ? sum / run.length : sum
      group[column.key] = Math.round(value * 100) / 100
    }
    groups.push(group)
  }
  return groups
}

export interface ChartRequest {
  chart: ChartKind
  title: string
  x: string
  series: readonly string[]
}

export function buildChart(
  dataset: Dataset,
  request: ChartRequest,
  locale: AssistantLocale
): Built<ChartBlock> {
  const picked = pick(dataset, [request.x, ...request.series])
  if ("unknown" in picked) {
    return unknownColumns(dataset, picked.unknown)
  }
  const x = picked.columns.find((column) => column.key === request.x)
  const series = picked.columns.filter(
    (column) => column.key !== request.x && request.series.includes(column.key)
  )
  const notNumeric = series.filter((column) => !NUMERIC.has(column.format))
  if (x === undefined || series.length === 0 || notNumeric.length > 0) {
    return {
      ok: false,
      error: "series_not_numeric",
      detail: {
        numeric_columns: dataset.columns
          .filter((column) => NUMERIC.has(column.format))
          .map((column) => column.key),
      },
    }
  }
  if (request.chart === "pie" && series.length !== 1) {
    return { ok: false, error: "pie_takes_one_series", detail: {} }
  }
  const shown = series.slice(0, CHAT_CAPS.chartSeries)
  const all = rowsOf(dataset, [x, ...shown], dataset.rows)
  const [first] = shown
  let rows: Row[]
  let note: Record<string, unknown> = {}
  if (request.chart === "pie" && first !== undefined) {
    rows = pieRows(all, x, first, locale)
  } else if (all.length > CHAT_CAPS.chartPoints && request.chart === "line") {
    const size = Math.ceil(all.length / CHAT_CAPS.chartPoints)
    rows = grouped(all, x, shown, size)
    note = { grouped_rows_per_point: size }
  } else {
    rows = all.slice(0, CHAT_CAPS.chartPoints)
  }
  if (rows.length === 0) {
    return { ok: false, error: "no_rows", detail: {} }
  }
  return {
    ok: true,
    block: {
      type: "chart",
      chart: request.chart,
      title: titleOf(request.title),
      x,
      series: shown,
      rows,
      ...currencyOf(dataset, shown),
    },
    note: { points: rows.length, ...note },
  }
}

/** One line of what was shown, for the model's later turns: names and counts, no cell. */
export function shownLine(dataset: Dataset, block: TableBlock | ChartBlock): string {
  const columns =
    block.type === "table"
      ? block.columns.map((column) => column.key)
      : [block.x.key, ...block.series.map((column) => column.key)]
  const kind = block.type === "table" ? "table" : `${block.chart} chart`
  return `[shown ${kind} of ${dataset.name}: ${columns.join(", ")}; ${String(block.rows.length)} rows]`
}
