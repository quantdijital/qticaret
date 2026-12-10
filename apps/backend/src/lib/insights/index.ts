import { basketRule, ordersRule, productDropRule, productSurgeRule, salesRule } from "./rules-sales"
import {
  idleStockRule,
  paymentShiftRule,
  returningShiftRule,
  returnsRule,
  sourceShiftRule,
  stockCoverRule,
  zeroSearchRule,
} from "./rules-shop"
import { MAX_INSIGHTS } from "./thresholds"
import type { Insight, InsightInput, InsightPart, Ranked } from "./types"

export type * from "./types"

/**
 * The panel report a part of the input stands for: a person is given the
 * insights of a part only when their role may `GET` that report
 * (lib/staff/permissions.ts, as the chat's tools are), and the part is
 * not read at all otherwise.
 */
export const PART_ROUTES: Readonly<Record<InsightPart, string>> = {
  sales: "/admin/reports/sales",
  cover: "/admin/reports/stock",
  idle: "/admin/reports/stock",
  returns: "/admin/reports/sales",
  search: "/admin/reports/search",
  payments: "/admin/reports/finance",
  sources: "/admin/reports/sales",
  buyers: "/admin/reports/customers",
}

export interface InsightRule {
  part: InsightPart
  run: (input: InsightInput) => Ranked | null
}

export const INSIGHT_RULES: readonly InsightRule[] = [
  { part: "sales", run: salesRule },
  { part: "sales", run: ordersRule },
  { part: "sales", run: basketRule },
  { part: "sales", run: productSurgeRule },
  { part: "sales", run: productDropRule },
  { part: "cover", run: stockCoverRule },
  { part: "idle", run: idleStockRule },
  { part: "returns", run: returnsRule },
  { part: "search", run: zeroSearchRule },
  { part: "payments", run: paymentShiftRule },
  { part: "sources", run: sourceShiftRule },
  { part: "buyers", run: returningShiftRule },
]

const SEVERITY_ORDER = { warn: 0, good: 1, info: 2 } as const

const direction = (key: string) =>
  key.endsWith("_up") ? "up" : key.endsWith("_down") ? "down" : null

/**
 * Warnings first, then the biggest change; at most MAX_INSIGHTS. The
 * order count says nothing new beside revenue moving the same way, so it
 * goes then.
 */
export function rankInsights(found: readonly Ranked[]): Insight[] {
  const sales = found.find((insight) => insight.key.startsWith("sales_"))
  return found
    .filter(
      (insight) =>
        !(
          insight.key.startsWith("orders_") &&
          sales &&
          direction(sales.key) === direction(insight.key)
        )
    )
    .sort(
      (a, b) =>
        SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
        b.weight - a.weight ||
        a.key.localeCompare(b.key)
    )
    .slice(0, MAX_INSIGHTS)
    .map(({ key, severity, facts, question_key }) => ({ key, severity, facts, question_key }))
}

/** The insights of the parts given, ranked. */
export function insightsOf(input: InsightInput): Insight[] {
  return rankInsights(
    INSIGHT_RULES.flatMap((rule) => {
      if (input[rule.part] === undefined) {
        return []
      }
      const found = rule.run(input)
      return found ? [found] : []
    })
  )
}
