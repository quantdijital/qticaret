/**
 * The dashboard's insights (Öne çıkanlar): what changed or stands out in
 * the shop, found by rules over the reports' numbers, never by a model.
 * An insight carries numbers and the panel words them; no customer is
 * named in one.
 */

export type InsightSeverity = "good" | "info" | "warn"

export type InsightFact = number | string | null | readonly string[]

export interface Insight {
  /** What it is about, stable across weeks: the panel's sentence and the dismissal key. */
  key: string
  severity: InsightSeverity
  facts: Readonly<Record<string, InsightFact>>
  /** The chat question it opens, from the panel's closed list. */
  question_key: string
}

/** An insight with the weight it is ranked by (the size of the change); not answered. */
export interface Ranked extends Insight {
  weight: number
}

/** Revenue (lira) and sold orders of a week. */
export interface WeekSales {
  sales: number
  orders: number
}

export interface ProductWeeks {
  product_id: string
  title: string
  /** Lira, this week and the one before. */
  current: number
  previous: number
}

export interface VariantCover {
  product_id: string
  title: string
  variant_title: string | null
  /** Sellable now, locations together. */
  available: number
  /** Units sold over COVER_SALES_DAYS. */
  sold: number
}

export interface IdleStock {
  value: number
  idle_value: number
  idle_items: number
  idle_days: number
}

export interface ReturnWeeks {
  /** Return and exchange requests opened in the last week, and its orders. */
  current: { requests: number; orders: number }
  /** The same over the RETURN_NORM_WEEKS weeks before. */
  norm: { requests: number; orders: number }
}

export interface ZeroSearches {
  searches: number
  zero_results: number
  /** The terms that found nothing most often, the most first. */
  terms: readonly { term: string; zero_results: number }[]
}

/** Orders per payment method or traffic source, by week. */
export interface ShareWeeks {
  current: ReadonlyMap<string, number>
  previous: ReadonlyMap<string, number>
}

export interface BuyerWeeks {
  current: { buyers: number; returning: number }
  previous: { buyers: number; returning: number }
}

/** What the rules read; a part left out (not allowed, or not read) runs no rule. */
export interface InsightInput {
  sales?: { current: WeekSales; previous: WeekSales; products: readonly ProductWeeks[] }
  cover?: readonly VariantCover[]
  idle?: IdleStock
  returns?: ReturnWeeks
  search?: ZeroSearches
  payments?: ShareWeeks
  sources?: ShareWeeks
  buyers?: BuyerWeeks
}

export type InsightPart = keyof InsightInput
