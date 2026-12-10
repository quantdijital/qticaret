import { Pie, PieChart, Tooltip } from "recharts"
import { ChartContainer } from "../ui/chart"
import { formatPercent } from "../lib/format"
import { cn } from "../lib/utils"
import { colorAt } from "./series"
import { ChartTooltip } from "./series-view"

export interface ShareSlice {
  label: string
  value: number
}

interface ShareChartProps {
  /** Up to eight parts; more belong under one "Diğer" before they get here. */
  slices: ShareSlice[]
  formatValue: (value: number) => string
  /** What the chart shows, for assistive tech; the numbers are in the legend. */
  label: string
  /** The share column beside each value; off when the values are already shares (%62,4 beside %62). */
  share?: boolean
  className?: string
}

/**
 * Parts of a whole as a ring (dataviz: share), with a legend that names
 * each part and carries its value and share, so colour never carries it
 * alone. Parts of zero or less are left out of the ring, kept in the legend.
 */
export function ShareChart({
  slices,
  formatValue,
  label,
  share = true,
  className,
}: ShareChartProps) {
  const total = slices.reduce((sum, slice) => sum + Math.max(slice.value, 0), 0)
  const data = slices.map((slice, index) => ({
    name: slice.label,
    value: Math.max(slice.value, 0),
    fill: colorAt(index),
  }))
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:gap-6">
      <ChartContainer
        config={{}}
        role="img"
        aria-label={label}
        className={cn("aspect-square h-48 shrink-0", className)}
      >
        <PieChart>
          <Tooltip
            content={(props) => {
              const entry = props.payload[0] as
                { name?: unknown; value?: unknown; payload?: { fill?: string } } | undefined
              return props.active && entry ? (
                <ChartTooltip
                  lines={[
                    {
                      key: String(entry.name),
                      name: String(entry.name),
                      value: formatValue(Number(entry.value)),
                      color: entry.payload?.fill ?? colorAt(0),
                    },
                  ]}
                />
              ) : null
            }}
          />
          <Pie
            data={data.filter((slice) => slice.value > 0)}
            dataKey="value"
            nameKey="name"
            innerRadius="58%"
            outerRadius="96%"
            paddingAngle={1}
            stroke="var(--card)"
            strokeWidth={2}
            isAnimationActive={false}
          />
        </PieChart>
      </ChartContainer>
      <ul className="flex w-full min-w-0 flex-col gap-2">
        {data.map((slice, index) => (
          <li key={index} className="flex items-center gap-2.5 text-sm">
            <span
              aria-hidden="true"
              className="size-2.5 shrink-0 rounded-sm"
              style={{ background: slice.fill }}
            />
            <span className="min-w-0 flex-1 truncate">{slice.name}</span>
            <span className="tabular font-medium">{formatValue(slices[index]?.value ?? 0)}</span>
            {share ? (
              <span className="tabular w-12 text-right text-muted-foreground">
                {total > 0 ? formatPercent(slice.value / total) : "–"}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  )
}
