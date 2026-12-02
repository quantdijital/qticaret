import type { TooltipLine } from "./series"

/** A chart's tooltip: an optional heading, then each series' mark, name and formatted value. */
export function ChartTooltip({ title, lines }: { title?: string; lines: TooltipLine[] }) {
  if (lines.length === 0) {
    return null
  }
  return (
    <div className="min-w-40 rounded-md border bg-popover px-3 py-2 text-popover-foreground shadow-overlay">
      {title ? <p className="mb-1.5 text-xs text-muted-foreground">{title}</p> : null}
      <ul className="flex flex-col gap-1">
        {lines.map((line) => (
          <li key={line.key} className="flex items-center gap-2 text-xs">
            <span
              aria-hidden="true"
              className="size-2 shrink-0 rounded-sm"
              style={{ background: line.color }}
            />
            <span className="text-muted-foreground">{line.name}</span>
            <span className="tabular ml-auto pl-4 text-sm font-semibold text-foreground">
              {line.value}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The series by name beside their colours, so colour never carries a series alone. */
export function ChartLegend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
      {items.map((item, index) => (
        <li key={index} className="flex min-w-0 items-center gap-1.5">
          <span
            aria-hidden="true"
            className="size-2.5 shrink-0 rounded-sm"
            style={{ background: item.color }}
          />
          <span className="truncate">{item.label}</span>
        </li>
      ))}
    </ul>
  )
}
