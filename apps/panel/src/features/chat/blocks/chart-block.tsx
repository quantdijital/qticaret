import { Table2 } from "lucide-react"
import { useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { BarList } from "@qticaret/admin-ui/charts/bar-list"
import { ColumnChart } from "@qticaret/admin-ui/charts/column-chart"
import { LineChart } from "@qticaret/admin-ui/charts/line-chart"
import { ShareChart } from "@qticaret/admin-ui/charts/share-chart"
import { Button } from "@qticaret/admin-ui/ui/button"
import type { ChartBlock } from "../api/types"
import { BlockCard } from "./block-card"
import { cellNumber, formatAxis, formatCategory, formatNumber } from "./format"
import { KpiStrip } from "./rich/kpi-tiles"
import { kpisOf } from "./rich/shape"
import { BlockRows, CsvButton } from "./table-block"

/**
 * A chart of a reply in its card: a line, bars or a ring through the
 * shared wrappers, values in the tooltip formatted as the column says.
 * Bars of named things (products, categories) with one series are drawn
 * as a ranked list, so every name is read whole and every value printed;
 * bars over time stay columns. "Tabloyu göster" opens the same rows as a
 * table, for a keyboard or a screen reader as for anyone who wants the
 * numbers.
 */
export function ChartBlockView({ block }: { block: ChartBlock }) {
  const { t } = useTranslation()
  const [table, setTable] = useState(false)
  const tableId = useId()
  const { x, series, rows, currency } = block
  const label = t("ai.chat.chartLabel", { title: block.title })
  const first = series[0]
  const formatValue = (value: number, index: number) =>
    formatNumber(value, series[index]?.format ?? "number", currency)
  const points = rows.map((row) => ({
    label: formatCategory(row[x.key] ?? null, x.format),
    values: series.map((each) => cellNumber(row[each.key] ?? null)),
  }))
  const columns = [x, ...series]
  const ranked = block.chart === "bar" && series.length === 1 && x.format === "text"
  return (
    <BlockCard
      title={block.title}
      actions={
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="text-muted-foreground"
          aria-expanded={table}
          aria-controls={tableId}
          onClick={() => {
            setTable((now) => !now)
          }}
        >
          <Table2 aria-hidden="true" />
          {t(table ? "ai.chat.hideTable" : "ai.chat.showTable")}
        </Button>
      }
    >
      {/* A line over time leads with its totals and their change */}
      <KpiStrip kpis={kpisOf(block)} currency={currency} />
      {block.chart === "pie" ? (
        <ShareChart
          label={label}
          slices={points.map((point) => ({ label: point.label, value: point.values[0] ?? 0 }))}
          formatValue={(value) => formatValue(value, 0)}
          share={first?.format !== "percent"}
        />
      ) : ranked ? (
        <div role="figure" aria-label={label}>
          <BarList
            items={points.map((point, index) => ({
              key: String(index),
              label: point.label,
              value: point.values[0] ?? 0,
              display: point.values[0] === null ? "—" : formatValue(point.values[0] ?? 0, 0),
            }))}
          />
        </div>
      ) : block.chart === "bar" ? (
        <ColumnChart
          label={label}
          points={points}
          series={series}
          formatValue={formatValue}
          formatTick={(value) => formatAxis(value, first?.format ?? "number", currency)}
        />
      ) : (
        <LineChart
          label={label}
          points={points}
          series={series}
          formatValue={formatValue}
          formatTick={(value) => formatAxis(value, first?.format ?? "number", currency)}
        />
      )}
      <div id={tableId} hidden={!table} className="flex flex-col gap-2">
        {table ? (
          <>
            <div className="-mx-3 border-y sm:-mx-4">
              <BlockRows
                title={block.title}
                columns={columns}
                rows={rows}
                currency={currency}
                bare
              />
            </div>
            <div className="flex justify-end">
              <CsvButton title={block.title} columns={columns} rows={rows} />
            </div>
          </>
        ) : null}
      </div>
    </BlockCard>
  )
}
