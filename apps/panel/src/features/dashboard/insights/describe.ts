import type { TFunction } from "i18next"
import { formatCount, formatMoney, formatPercent } from "@qticaret/admin-ui/lib/format"
import type { Insight, InsightFact } from "@/features/dashboard/api/insights"

/**
 * An insight as the dashboard says it: one sentence from
 * `dashboard.insights.rows.<key>` with its numbers formatted as the
 * reports format them, and the screen to look closer. The facts are the
 * server's numbers; text among them (a product's name, a search term) is
 * drawn as plain text.
 */

const CURRENCY = "try"

export interface InsightLink {
  to: string
  search?: Readonly<Record<string, string>>
  /** `dashboard.insights.open.<label>`. */
  label: "report" | "product"
}

export interface DescribedInsight {
  text: string
  link: InsightLink | null
}

const num = (fact: InsightFact | undefined): number => (typeof fact === "number" ? fact : 0)
const str = (fact: InsightFact | undefined): string => (typeof fact === "string" ? fact : "")
const list = (fact: InsightFact | undefined): readonly string[] =>
  Array.isArray(fact) ? fact.filter((entry): entry is string => typeof entry === "string") : []

const WEEK = { period: "7d" } as const

const report = (to: string, search: Readonly<Record<string, string>> = WEEK): InsightLink => ({
  to,
  search,
  label: "report",
})

const product = (id: string): InsightLink | null =>
  id === "" ? null : { to: `/products/${encodeURIComponent(id)}`, label: "product" }

/** Where each insight is looked at closer. */
function linkOf(insight: Insight): InsightLink | null {
  const { key, facts } = insight
  if (key.startsWith("sales_") || key.startsWith("orders_") || key.startsWith("basket_")) {
    return report("/reports")
  }
  if (key === "product_surge" || key === "product_drop" || key === "stock_cover") {
    return product(str(facts["product_id"]))
  }
  if (key === "idle_stock") {
    return report("/reports/stock", {})
  }
  if (key === "returns_up" || key === "source_shift") {
    return report("/reports/marketing")
  }
  if (key === "search_zero") {
    return report("/reports/search")
  }
  if (key === "payment_shift") {
    return report("/reports/finance")
  }
  if (key === "returning_up" || key === "new_buyers_up") {
    return report("/reports/customers")
  }
  return null
}

/** The sentence's values: amounts, percents and counts as the reports write them. */
function valuesOf(insight: Insight, t: TFunction): Record<string, string | number> {
  const { key, facts } = insight
  const money = (name: string) => formatMoney(num(facts[name]), CURRENCY)
  const percent = (name: string) => formatPercent(Math.abs(num(facts[name])))
  const days = num(facts["days"])
  if (
    key.startsWith("sales_") ||
    key.startsWith("basket_") ||
    key === "product_surge" ||
    key === "product_drop"
  ) {
    return {
      days,
      change: percent("change"),
      current: money("current"),
      previous: money("previous"),
      title: str(facts["title"]),
    }
  }
  if (key.startsWith("orders_")) {
    return {
      days,
      change: percent("change"),
      current: formatCount(num(facts["current"])),
      previous: formatCount(num(facts["previous"])),
    }
  }
  if (key === "stock_cover") {
    const title = str(facts["title"])
    const variant = str(facts["variant_title"])
    return {
      count: num(facts["cover_days"]),
      product: variant !== "" && variant !== title ? `${title} (${variant})` : title,
      available: formatCount(num(facts["available"])),
      perDay: formatCount(num(facts["per_day"])),
    }
  }
  if (key === "idle_stock") {
    return {
      count: num(facts["items"]),
      days: num(facts["idle_days"]),
      value: money("idle_value"),
      share: percent("share"),
    }
  }
  if (key === "returns_up") {
    return {
      count: num(facts["requests"]),
      days,
      rate: percent("rate"),
      norm: percent("norm"),
      weeks: num(facts["weeks"]),
    }
  }
  if (key === "search_zero") {
    return {
      count: num(facts["zero_results"]),
      days,
      terms: list(facts["terms"])
        .map((term) => `“${term}”`)
        .join(", "),
    }
  }
  const name = str(facts["name"])
  // New buyers' share is what returning buyers' is not
  const flip = key === "new_buyers_up"
  const share = num(facts["share"])
  const previous = num(facts["previous"])
  return {
    days,
    name:
      key === "payment_shift"
        ? t(`reports.finance.methods.${name}`, { defaultValue: name })
        : key === "source_shift"
          ? t(`reports.marketing.sources.names.${name}`, { defaultValue: name })
          : name,
    share: formatPercent(flip ? 1 - share : share),
    previous: formatPercent(flip ? 1 - previous : previous),
  }
}

/** The insight's sentence and link; null for a key this panel does not know (a newer server). */
export function describeInsight(insight: Insight, t: TFunction): DescribedInsight | null {
  const words = `dashboard.insights.rows.${insight.key}`
  const values = valuesOf(insight, t)
  const text = t(words, { ...values, defaultValue: "" })
  return text === "" ? null : { text, link: linkOf(insight) }
}
