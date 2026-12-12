import { useTranslation } from "react-i18next"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import type { Row } from "../../api/types"
import { cellNumber, formatCell } from "../format"
import type { Ranked } from "./shape"

/**
 * Named things and their numbers as a ranked list (top products,
 * categories): the rank, the name in weight with its other numbers
 * quietly under it, the main number at the end over a bar of its share
 * of the largest. Rows the server sent, in its order.
 */
export function RankedList({
  label,
  shape,
  rows,
  currency,
}: {
  label: string
  shape: Ranked
  rows: readonly Row[]
  currency?: string | undefined
}) {
  const { t } = useTranslation()
  const values = rows.map((row) => Math.max(0, cellNumber(row[shape.value.key] ?? null) ?? 0))
  const max = Math.max(...values, 0)
  return (
    <ol aria-label={label} data-slot="ranked-list" className="flex flex-col">
      {rows.map((row, index) => {
        const share = max > 0 ? ((values[index] ?? 0) / max) * 100 : 0
        const others = shape.others
          .map(
            (column) =>
              `${column.label} ${formatCell(row[column.key] ?? null, column.format, currency)}`
          )
          .join(" · ")
        const state = shape.state ? row[shape.state.key] : null
        return (
          <li
            key={index}
            className="flex items-center gap-3 border-b px-3 py-2.5 last:border-b-0 sm:px-4"
          >
            <span className="w-5 shrink-0 text-right text-xs font-medium text-muted-foreground tabular-nums">
              <span className="sr-only">{t("ai.chat.rich.rank")} </span>
              {index + 1}
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate text-sm font-medium">
                  {formatCell(row[shape.name.key] ?? null, "text")}
                </span>
                <span className="shrink-0 text-sm font-semibold tabular-nums">
                  {formatCell(row[shape.value.key] ?? null, shape.value.format, currency)}
                </span>
              </div>
              <div className="flex items-center gap-3">
                <div className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-chart-1"
                    style={{ width: `${String(share)}%` }}
                  />
                </div>
                {others === "" ? null : (
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums max-sm:hidden">
                    {others}
                  </span>
                )}
              </div>
            </div>
            {typeof state === "string" && state !== "" ? (
              <StatusBadge tone="neutral">{state}</StatusBadge>
            ) : null}
          </li>
        )
      })}
    </ol>
  )
}
