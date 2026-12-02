import type { ChartConfig } from "../ui/chart"

/**
 * What the charts that compare series share (LineChart, ColumnChart,
 * ShareChart): the categorical slots of the theme (`--chart-1..5`, light
 * and dark), a tooltip that names each series beside its formatted value,
 * and a legend so colour never carries a series alone.
 */

/** A point on the category axis with one value a series; null: no mark there. */
export interface SeriesPoint {
  label: string
  values: (number | null)[]
}

export interface SeriesChartProps {
  points: SeriesPoint[]
  /** One to four series, in the order of each point's `values`. */
  series: { label: string }[]
  /** The full value for the tooltip (₺1.250,80), by the series' place. */
  formatValue: (value: number, seriesIndex: number) => string
  /** The compact value for the axis (₺1,3 B). */
  formatTick: (value: number) => string
  /** What the chart shows, for assistive tech; the numbers belong in a table beside it. */
  label: string
  className?: string
}

export const SERIES_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-ramp-1)",
  "var(--chart-ramp-3)",
  "var(--chart-muted)",
] as const

export const colorAt = (index: number): string =>
  SERIES_COLORS[index % SERIES_COLORS.length] ?? "var(--chart-1)"

/** Recharts keys: `s0`, `s1`… so no label of the data is ever read as a path. */
export const seriesKey = (index: number) => `s${String(index)}`

export const seriesConfig = (series: readonly { label: string }[]): ChartConfig =>
  Object.fromEntries(
    series.map((each, index) => [seriesKey(index), { label: each.label, color: colorAt(index) }])
  )

/** The points as Recharts rows: `{ label, s0, s1 }`. */
export const seriesRows = (points: readonly SeriesPoint[], count: number) =>
  points.map((point) => ({
    label: point.label,
    ...Object.fromEntries(
      Array.from({ length: count }, (_, index) => [seriesKey(index), point.values[index] ?? null])
    ),
  }))

export interface TooltipLine {
  key: string
  name: string
  value: string
  color: string
}

interface TooltipEntry {
  dataKey?: unknown
  value?: unknown
}

/** A cartesian tooltip's payload as lines, the series named and their values formatted. */
export function seriesLines(
  payload: readonly TooltipEntry[] | undefined,
  series: readonly { label: string }[],
  formatValue: (value: number, seriesIndex: number) => string
): TooltipLine[] {
  return (payload ?? []).flatMap((entry): TooltipLine[] => {
    const index = Number(String(entry.dataKey).slice(1))
    const value = Number(entry.value)
    const named = series[index]
    if (!named || entry.value === null || entry.value === undefined || Number.isNaN(value)) {
      return []
    }
    return [
      {
        key: seriesKey(index),
        name: named.label,
        value: formatValue(value, index),
        color: colorAt(index),
      },
    ]
  })
}
