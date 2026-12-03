import {
  CartesianGrid,
  Line,
  LineChart as RechartsLineChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import { ChartContainer } from "../ui/chart"
import { cn } from "../lib/utils"
import { colorAt, seriesConfig, seriesKey, seriesLines, seriesRows } from "./series"
import type { SeriesChartProps } from "./series"
import { ChartLegend, ChartTooltip } from "./series-view"

/**
 * One to four series over a shared axis as lines (dataviz: change over
 * time): hairline grid, a crosshair tooltip that lists every series, a
 * legend once there is more than one. TrendChart stays the chart for one
 * series against its previous period.
 */
export function LineChart({
  points,
  series,
  formatValue,
  formatTick,
  label,
  className,
}: SeriesChartProps) {
  return (
    <div className="flex flex-col gap-3">
      <ChartContainer
        config={seriesConfig(series)}
        role="img"
        aria-label={label}
        className={cn("aspect-auto h-64 w-full", className)}
      >
        <RechartsLineChart
          data={seriesRows(points, series.length)}
          margin={{ top: 8, right: 8, bottom: 0, left: 4 }}
        >
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={{ stroke: "var(--border)" }}
            tickMargin={10}
            minTickGap={28}
            interval="preserveStartEnd"
          />
          <YAxis
            width={64}
            tickLine={false}
            axisLine={false}
            tickMargin={6}
            tickCount={5}
            tickFormatter={formatTick}
          />
          <Tooltip
            cursor={{ stroke: "var(--border)", strokeWidth: 1 }}
            content={(props) =>
              props.active ? (
                <ChartTooltip
                  title={String(props.label ?? "")}
                  lines={seriesLines(props.payload, series, formatValue)}
                />
              ) : null
            }
          />
          {series.map((_, index) => (
            <Line
              key={seriesKey(index)}
              dataKey={seriesKey(index)}
              type="monotone"
              stroke={colorAt(index)}
              strokeWidth={2}
              dot={points.length <= 12 ? { r: 2.5, strokeWidth: 0, fill: colorAt(index) } : false}
              activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
              connectNulls
              isAnimationActive={false}
            />
          ))}
        </RechartsLineChart>
      </ChartContainer>
      {series.length > 1 ? (
        <ChartLegend
          items={series.map((each, index) => ({ label: each.label, color: colorAt(index) }))}
        />
      ) : null}
    </div>
  )
}
