/**
 * What a summary e-mail (Özet e-postası) carries: counts, lira and
 * product names only; never a customer's name, address, e-mail or phone.
 * A part its recipient's role may not read is null or left out.
 */

export const ATTENTION_KEYS = [
  "out_of_stock",
  "low_stock",
  "late_shipments",
  "to_ship",
  "open_returns",
  "pending_questions",
  "pending_reviews",
  "unread_contact",
  "failed_payments",
  "marketplace_issues",
] as const
export type AttentionKey = (typeof ATTENTION_KEYS)[number]

export interface SummaryAttention {
  key: AttentionKey
  count: number
  /** The panel screen it opens. */
  url: string
  /** A marketplace's name, for its own line. */
  channel?: string | null
}

export interface SummarySales {
  orders: number
  previous_orders: number
  /** Lira. */
  revenue: number
  previous_revenue: number
  average: number
  previous_average: number
  top: { title: string; units: number; revenue: number }[]
  /** Each day's revenue (weekly only; empty for a day). */
  days: { day: string; revenue: number }[]
  /** Orders in other currencies (the `/en` market), counted beside the lira. */
  other_currency_orders: number
}

export const TIP_KEYS = [
  "stock_cover",
  "returns_up",
  "idle_stock",
  "product_drop",
  "sales_down",
  "search_zero",
] as const
export type TipKey = (typeof TIP_KEYS)[number]

export interface SummaryTip {
  key: TipKey
  values: Record<string, string | number>
  url: string
}

export interface StaffSummaryVars {
  kind: "daily" | "weekly"
  /** First and last day, `YYYY-MM-DD` (Turkey). */
  from: string
  last: string
  sales: SummarySales | null
  new_customers: number | null
  attention: SummaryAttention[]
  tip: SummaryTip | null
  /** A test send from the settings, said in the mail. */
  sample: boolean
  links: {
    /** The sales report over the period; null for a role that may not read it. */
    report: string | null
    settings: string
    /** The recipient's one-click way out of the summary; null without a public address. */
    off: string | null
  }
}
