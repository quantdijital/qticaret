import type { ReactNode } from "react"
import { formatCount } from "../lib/format"
import { cn } from "../lib/utils"
import type { StatusTone } from "./status-badge"

export interface Portion {
  key: string
  label: string
  value: number
  /** A state colour (docs/18 §2): the legend's words and count carry it too. */
  tone: StatusTone
}

const FILL: Record<StatusTone, string> = {
  neutral: "bg-muted-foreground/35",
  info: "bg-info",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-destructive",
}

/**
 * Parts of a whole in state colours (docs/18 "Üst panel: yönetim merkezi
 * dili"): a thin segmented bar, 2 px apart, then one legend line per
 * state with its dot, words and count; never a pie. Each legend item may
 * be wrapped (a link to the filtered list behind the number) by `wrap`.
 * Zero parts stay in the legend, quiet, so the eye learns one order.
 */
export function DistributionBar({
  label,
  portions,
  wrap,
  className,
}: {
  /** What the whole is ("Sağlık"): the bar's accessible name. */
  label: string
  portions: Portion[]
  wrap?: (portion: Portion, children: ReactNode) => ReactNode
  className?: string
}) {
  const total = portions.reduce((sum, each) => sum + each.value, 0)
  const summary = portions.map((each) => `${each.label} ${formatCount(each.value)}`).join(", ")
  return (
    <div className={cn("flex min-w-0 flex-col gap-2.5", className)}>
      <div
        role="img"
        aria-label={`${label}: ${summary}`}
        className="flex h-2 w-full gap-[2px] overflow-hidden rounded-full bg-muted"
      >
        {total > 0
          ? portions
              .filter((each) => each.value > 0)
              .map((each) => (
                <div
                  key={each.key}
                  className={cn("h-full first:rounded-l-full last:rounded-r-full", FILL[each.tone])}
                  style={{ width: `${String((each.value / total) * 100)}%` }}
                />
              ))
          : null}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-[13px] leading-5">
        {portions.map((each) => {
          const item = (
            <span
              className={cn(
                "inline-flex items-center gap-1.5",
                each.value === 0 && "text-muted-foreground"
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "size-2 shrink-0 rounded-full",
                  each.value === 0 ? "bg-muted" : FILL[each.tone]
                )}
              />
              <span>{each.label}</span>
              <span className="tabular font-medium">{formatCount(each.value)}</span>
            </span>
          )
          return <li key={each.key}>{wrap && each.value > 0 ? wrap(each, item) : item}</li>
        })}
      </ul>
    </div>
  )
}
