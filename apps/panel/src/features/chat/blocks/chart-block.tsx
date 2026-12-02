import { Table2 } from "lucide-react"
import { useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { ColumnChart } from "@qticaret/admin-ui/charts/column-chart"
import { LineChart } from "@qticaret/admin-ui/charts/line-chart"
import { ShareChart } from "@qticaret/admin-ui/charts/share-chart"
import { Button } from "@qticaret/admin-ui/ui/button"
import type { ChartBlock } from "../api/types"
import { cellNumber, formatAxis, formatCategory, formatNumber } from "./format"
import { BlockRows, CsvButton } from "./table-block"

/**
 * A chart of a reply: its title above, a line, bars or a ring through the
 * shared wrappers, values in the tooltip formatted as the column says.
 * "Tabloyu göster" opens the same rows as a table, for a keyboard or a
 * screen reader as for anyone who wants the numbers.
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
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <div className="flex items-center gap-1">
        <h3 className="min-w-0 flex-1 truncate text-sm font-semibold">{block.title}</h3>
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
      </div>
      {block.chart === "pie" ? (
        <ShareChart
          label={label}
          slices={points.map((point) => ({ label: point.label, value: point.values[0] ?? 0 }))}
          formatValue={(value) => formatValue(value, 0)}
        />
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
            <BlockRows title={block.title} columns={columns} rows={rows} currency={currency} />
            <div className="flex justify-end">
              <CsvButton title={block.title} columns={columns} rows={rows} />
            </div>
          </>
        ) : null}
      </div>
    </section>
  )
}
