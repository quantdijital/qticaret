import type { Insight } from "../../insights/types"
import { decide } from "../../staff/permissions"
import type { StaffRole } from "../../staff/permissions"
import type { SummaryPeriod } from "./period"
import { ATTENTION_KEYS } from "./types"
import type {
  AttentionKey,
  StaffSummaryVars,
  SummaryAttention,
  SummarySales,
  SummaryTip,
  TipKey,
} from "./types"

/**
 * Who reads what in a summary e-mail (pure): every part beside the panel
 * route its numbers come from, kept for a recipient only when their role
 * may `GET` that route (lib/staff/permissions.ts `decide`, as the reports,
 * the dashboard's lists and the chat's tools are). The shop's numbers are
 * read once and filtered per recipient.
 */

export const SALES_ROUTE = "/admin/reports/sales"
export const CUSTOMERS_ROUTE = "/admin/reports/customers"

const MARKETPLACE_ROUTE = (channel: string) => `/admin/marketplaces/${channel}/issues`

/** The list or report each count is read from: a role closed to it gets no number. */
export const ATTENTION_ROUTES: Readonly<
  Record<Exclude<AttentionKey, "marketplace_issues">, string>
> = {
  out_of_stock: "/admin/stock-board",
  low_stock: "/admin/dashboard/tasks",
  late_shipments: "/admin/order-board",
  to_ship: "/admin/dashboard/tasks",
  open_returns: "/admin/return-requests",
  pending_questions: "/admin/product-questions",
  pending_reviews: "/admin/product-reviews",
  unread_contact: "/admin/contact-messages",
  failed_payments: "/admin/dashboard/tasks",
}

/** The panel screen of each count, as the dashboard's own cards open them. */
export function attentionPath(key: AttentionKey, facts: { late_before: string; channel?: string }) {
  const paths: Record<AttentionKey, string> = {
    out_of_stock: "/inventory?view=out",
    low_stock: "/inventory?view=low",
    late_shipments: `/orders?stage=to_ship&to=${facts.late_before}`,
    to_ship: "/orders?stage=to_ship",
    open_returns: "/orders/returns?view=requested",
    pending_questions: "/reviews/questions?status=pending",
    pending_reviews: "/reviews?status=pending",
    unread_contact: "/customers/contact-messages?status=new",
    failed_payments: "/extensions?category=payments",
    marketplace_issues: `/settings/marketplaces/${facts.channel ?? ""}?part=issues`,
  }
  return paths[key]
}

/** The insight each tip words, the part it is read from, and its screen. */
const TIPS: Readonly<Record<TipKey, { route: string; path: string }>> = {
  stock_cover: { route: "/admin/reports/stock", path: "/inventory?view=low" },
  idle_stock: { route: "/admin/reports/stock", path: "/reports/stock" },
  returns_up: { route: SALES_ROUTE, path: "/orders/returns" },
  product_drop: { route: SALES_ROUTE, path: "/reports/products" },
  sales_down: { route: SALES_ROUTE, path: "/reports" },
  search_zero: { route: "/admin/reports/search", path: "/reports/search" },
}

/** What the shop's numbers came to, read once for everyone. */
export interface SummaryFacts {
  /** Null when they could not be read. */
  sales: SummarySales | null
  new_customers: number | null
  counts: Partial<Record<Exclude<AttentionKey, "marketplace_issues">, number | undefined>>
  marketplace: { channel: string; name: string; count: number }[]
  /** The dashboard's insights, ranked (lib/insights). */
  insights: readonly Insight[]
  /** `YYYY-MM-DD`: an order to ship created up to this day is late. */
  late_before: string
  /**
   * A part the mail cannot do without (sales, the waiting counts, the
   * tasks) could not be read: a period's send waits for a later run.
   */
  incomplete: boolean
}

const allowed = (role: StaffRole, route: string) => decide(role, "GET", route).allowed

const percentOf = (value: unknown): number =>
  typeof value === "number" ? Math.round(Math.abs(value) * 100) : 0

/** The first ranked warning the role may read that a tip words; its numbers only. */
export function tipFor(insights: readonly Insight[], role: StaffRole): SummaryTip | null {
  for (const insight of insights) {
    if (insight.severity !== "warn" || !Object.hasOwn(TIPS, insight.key)) {
      continue
    }
    const key = insight.key as TipKey
    if (!allowed(role, TIPS[key].route)) {
      continue
    }
    const facts = insight.facts
    const title = typeof facts["title"] === "string" ? facts["title"] : ""
    const values: Record<TipKey, Record<string, string | number>> = {
      stock_cover: { title, days: Number(facts["cover_days"] ?? 0) },
      returns_up: { requests: Number(facts["requests"] ?? 0) },
      idle_stock: { items: Number(facts["items"] ?? 0), days: Number(facts["idle_days"] ?? 0) },
      product_drop: { title, change: percentOf(facts["change"]) },
      sales_down: { change: percentOf(facts["change"]) },
      search_zero: { count: Number(facts["zero_results"] ?? 0) },
    }
    return { key, values: values[key], url: TIPS[key].path }
  }
  return null
}

export interface SummaryOptions {
  /** The panel's origin, links made absolute with it. */
  panel: string
  /** The recipient's way out; null without a public address. */
  off: string | null
  sample: boolean
  /** Whether this mail carries the week's tip. */
  tip: boolean
}

/** One recipient's summary: the shop's facts as their role may read them. */
export function summaryFor(
  facts: SummaryFacts,
  role: StaffRole,
  period: SummaryPeriod,
  options: SummaryOptions
): StaffSummaryVars {
  const link = (path: string) => `${options.panel}${path}`
  const sales = facts.sales && allowed(role, SALES_ROUTE) ? facts.sales : null
  const attention = ATTENTION_KEYS.flatMap((key): SummaryAttention[] => {
    if (key === "marketplace_issues") {
      return facts.marketplace
        .filter((row) => row.count > 0 && allowed(role, MARKETPLACE_ROUTE(row.channel)))
        .map((row) => ({
          key,
          count: row.count,
          channel: row.name,
          url: link(attentionPath(key, { late_before: facts.late_before, channel: row.channel })),
        }))
    }
    const count = facts.counts[key]
    if (count === undefined || count <= 0 || !allowed(role, ATTENTION_ROUTES[key])) {
      return []
    }
    return [{ key, count, url: link(attentionPath(key, { late_before: facts.late_before })) }]
  })
  const tip = options.tip ? tipFor(facts.insights, role) : null
  return {
    kind: period.kind,
    from: period.key,
    last: period.last,
    sales,
    new_customers:
      facts.new_customers !== null && allowed(role, CUSTOMERS_ROUTE) ? facts.new_customers : null,
    attention,
    tip: tip ? { ...tip, url: link(tip.url) } : null,
    sample: options.sample,
    links: {
      report: sales ? link(`/reports?from=${period.key}&to=${period.last}`) : null,
      settings: link("/settings/notifications?part=staff"),
      off: options.off,
    },
  }
}

/** A quiet period: no orders the recipient sees and nothing waiting for them. */
export const isQuiet = (vars: StaffSummaryVars): boolean =>
  (vars.sales === null || vars.sales.orders === 0) &&
  vars.attention.every((line) => line.count === 0)
