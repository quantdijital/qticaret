import { ArrowDownRight, ArrowUpRight } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Sparkline } from "@qticaret/admin-ui/charts/sparkline"
import { cn } from "@qticaret/admin-ui/lib/utils"
import type { Column, Row } from "../../api/types"
import { formatCell, formatNumber } from "../format"
import type { Kpi } from "./shape"

const percent = new Intl.NumberFormat("tr-TR", {
  style: "percent",
  maximumFractionDigits: 1,
  signDisplay: "exceptZero",
})

/** "+%12,4" in the direction's own colour, the arrow saying it too. */
function Change({ value }: { value: number }) {
  const { t } = useTranslation()
  const up = value > 0
  const Arrow = up ? ArrowUpRight : ArrowDownRight
  return (
    <p className="flex flex-wrap items-center gap-x-1 text-xs leading-4 text-muted-foreground">
      <span
        className={cn(
          "inline-flex items-center gap-0.5 font-medium tabular-nums",
          value === 0 ? "text-muted-foreground" : up ? "text-success-text" : "text-destructive-text"
        )}
      >
        {value === 0 ? null : <Arrow aria-hidden="true" className="size-3.5" />}
        {percent.format(value / 100)}
      </span>
      {t("ai.chat.rich.vsPrevious")}
    </p>
  )
}

const TILE = "flex min-w-0 flex-col gap-1 rounded-lg border bg-card px-3 py-2.5"

/**
 * A line over time leads with its totals (assistant-ui's tool results,
 * our stat tiles): what the period added up to, its change against the
 * period before where the server sent one, and the shape in a sparkline.
 */
export function KpiStrip({
  kpis,
  currency,
}: {
  kpis: readonly Kpi[]
  currency?: string | undefined
}) {
  const { t } = useTranslation()
  if (kpis.length === 0) {
    return null
  }
  return (
    <div
      data-slot="kpi-strip"
      className={cn(
        "grid auto-rows-fr gap-2",
        kpis.length > 1 && "sm:grid-cols-2",
        kpis.length > 2 && "lg:grid-cols-3"
      )}
    >
      {kpis.map((kpi) => (
        <div key={kpi.column.key} className={TILE}>
          <p className="truncate text-xs leading-4 text-muted-foreground">
            {kpi.column.label} ·{" "}
            {t(kpi.column.format === "percent" ? "ai.chat.rich.average" : "ai.chat.rich.total")}
          </p>
          <p className="text-xl leading-7 font-semibold tracking-tight tabular-nums">
            {formatNumber(kpi.value, kpi.column.format, currency)}
          </p>
          {kpi.change === null ? null : <Change value={kpi.change} />}
          <Sparkline values={kpi.points} className="mt-auto h-8" />
        </div>
      ))}
    </div>
  )
}

/** A single row's numbers as tiles; its words (a period, a name) as the caption over them. */
export function StatTiles({
  columns,
  row,
  currency,
}: {
  columns: readonly Column[]
  row: Row
  currency?: string | undefined
}) {
  return (
    <div data-slot="stat-tiles" className="grid auto-rows-fr grid-cols-2 gap-2 sm:grid-cols-3">
      {columns.map((column) => (
        <div key={column.key} className={TILE}>
          <p className="truncate text-xs leading-4 text-muted-foreground">{column.label}</p>
          <p className="text-lg leading-7 font-semibold tracking-tight tabular-nums">
            {formatCell(row[column.key] ?? null, column.format, currency)}
          </p>
        </div>
      ))}
    </div>
  )
}
