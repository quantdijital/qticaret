import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from "recharts"
import { ChartContainer } from "../ui/chart"
import { cn } from "../lib/utils"
import { colorAt, seriesConfig, seriesKey, seriesLines, seriesRows } from "./series"
import type { SeriesChartProps } from "./series"
import { ChartLegend, ChartTooltip } from "./series-view"

/**
 * One to four series as vertical bars side by side (dataviz: comparison
 * across categories): hairline grid, a tooltip that lists every series of
 * the category pointed at, a legend once there is more than one.
 */
export function ColumnChart({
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
        <BarChart
          data={seriesRows(points, series.length)}
          margin={{ top: 8, right: 8, bottom: 0, left: 4 }}
          barCategoryGap="24%"
          barGap={2}
        >
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={{ stroke: "var(--border)" }}
            tickMargin={10}
            minTickGap={12}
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
            cursor={{ fill: "var(--muted)", opacity: 0.6 }}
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
            <Bar
              key={seriesKey(index)}
              dataKey={seriesKey(index)}
              fill={colorAt(index)}
              radius={[3, 3, 0, 0]}
              maxBarSize={40}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ChartContainer>
      {series.length > 1 ? (
        <ChartLegend
          items={series.map((each, index) => ({ label: each.label, color: colorAt(index) }))}
        />
      ) : null}
    </div>
  )
}
