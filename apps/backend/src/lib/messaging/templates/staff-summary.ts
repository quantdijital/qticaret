import { currentMessageLocale } from "../locale"
import type { StaffSummaryVars, SummarySales } from "../summary/types"
import { messageText } from "../texts"
import { renderEmail } from "./layout"
import type { EmailBlock } from "./layout"
import type { MessageTemplate } from "./types"

export type { StaffSummaryVars } from "../summary/types"

/**
 * The summary e-mail (Özet e-postası): yesterday's or last week's orders,
 * revenue and average basket against a week before, the best sellers and
 * new customers, then what waits, each line to its panel screen. Plain
 * and short, a table layout a phone reads; the text twin says the same.
 */

const TAGS = { tr: "tr-TR", en: "en-GB" } as const

const tag = () => TAGS[currentMessageLocale()]

/** Whole lira, the locale's digit groups: `18.450 TL`. */
export const moneyText = (lira: number): string =>
  `${new Intl.NumberFormat(tag(), { maximumFractionDigits: 0 }).format(Math.round(lira))} TL`

const countText = (value: number): string => new Intl.NumberFormat(tag()).format(value)

// The day's own date, read in Turkey whatever the server's zone
const dayDate = (day: string, options: Intl.DateTimeFormatOptions): string =>
  new Intl.DateTimeFormat(tag(), { timeZone: "UTC", ...options }).format(
    new Date(`${day}T00:00:00Z`)
  )

const longDate = (day: string) => dayDate(day, { day: "numeric", month: "long", weekday: "long" })
const shortDate = (day: string) => dayDate(day, { day: "numeric", month: "short" })
const barLabel = (day: string) => dayDate(day, { weekday: "short", day: "numeric" })

/** `+%12` in Turkish, `+12%` in English; null with nothing before. */
export function changeText(current: number, previous: number): string | null {
  if (previous <= 0) {
    return null
  }
  const percent = Math.round(((current - previous) / previous) * 100)
  const sign = percent > 0 ? "+" : percent < 0 ? "−" : "±"
  const size = String(Math.abs(percent))
  return currentMessageLocale() === "tr" ? `${sign}%${size}` : `${sign}${size}%`
}

function againstText(vars: StaffSummaryVars, current: number, previous: number, value: string) {
  const change = changeText(current, previous)
  return change
    ? messageText(`summary.against_${vars.kind}`, { change })
    : messageText(`summary.against_none_${vars.kind}`, { value })
}

function salesBlocks(vars: StaffSummaryVars, sales: SummarySales): EmailBlock[] {
  if (sales.orders === 0) {
    return [{ kind: "paragraph", text: messageText(`summary.quiet_${vars.kind}`) }]
  }
  const rows = [
    {
      label: messageText("summary.revenue"),
      value: `${moneyText(sales.revenue)} (${againstText(vars, sales.revenue, sales.previous_revenue, moneyText(sales.previous_revenue))})`,
      strong: true,
    },
    {
      label: messageText("summary.orders"),
      value: `${countText(sales.orders)} (${againstText(vars, sales.orders, sales.previous_orders, countText(sales.previous_orders))})`,
    },
    { label: messageText("summary.average"), value: moneyText(sales.average) },
    ...(vars.new_customers === null
      ? []
      : [{ label: messageText("summary.new_customers"), value: countText(vars.new_customers) }]),
    ...(sales.other_currency_orders > 0
      ? [
          {
            label: messageText("summary.other_currencies"),
            value: countText(sales.other_currency_orders),
          },
        ]
      : []),
  ]
  const top = sales.top.slice(0, 3)
  const longest = Math.max(0, ...sales.days.map((day) => day.revenue))
  return [
    { kind: "summary", rows },
    ...(top.length > 0
      ? [
          {
            kind: "details" as const,
            title: messageText("summary.top"),
            lines: top.map((product, index) =>
              messageText("summary.top_line", {
                rank: index + 1,
                title: product.title,
                units: countText(product.units),
                revenue: moneyText(product.revenue),
              })
            ),
          },
        ]
      : []),
    ...(sales.days.length > 1
      ? [
          { kind: "note" as const, text: messageText("summary.days") },
          {
            kind: "bars" as const,
            rows: sales.days.map((day) => ({
              label: barLabel(day.day),
              value: moneyText(day.revenue),
              share: longest > 0 ? day.revenue / longest : 0,
            })),
          },
        ]
      : []),
  ]
}

function attentionBlocks(vars: StaffSummaryVars): EmailBlock[] {
  const lines = vars.attention.filter((line) => line.count > 0)
  if (lines.length === 0) {
    return [
      { kind: "heading", text: messageText("summary.attention") },
      { kind: "note", text: messageText("summary.attention_none") },
    ]
  }
  return [
    { kind: "heading", text: messageText("summary.attention") },
    {
      kind: "list",
      ordered: false,
      items: lines.map((line) => [
        {
          text: messageText("summary.attention_line", {
            label: messageText(`summary.attention.${line.key}`, { channel: line.channel ?? "" }),
            count: countText(line.count),
          }),
          href: line.url,
        },
      ]),
    },
  ]
}

function tipBlocks(vars: StaffSummaryVars): EmailBlock[] {
  if (!vars.tip) {
    return []
  }
  return [
    {
      kind: "rich",
      runs: [
        { text: `${messageText("summary.tip")}: `, bold: true },
        { text: messageText(`summary.tip.${vars.tip.key}`, vars.tip.values), href: vars.tip.url },
      ],
    },
  ]
}

/** The subject: the numbers when the role reads them, else what waits. */
function subjectOf(vars: StaffSummaryVars): string {
  if (!vars.sales) {
    const waiting = vars.attention.reduce((sum, line) => sum + line.count, 0)
    return messageText(`summary.subject_plain_${vars.kind}`, { count: countText(waiting) })
  }
  if (vars.sales.orders === 0) {
    return messageText(`summary.subject_quiet_${vars.kind}`)
  }
  return messageText(`summary.subject_${vars.kind}`, {
    orders: countText(vars.sales.orders),
    revenue: moneyText(vars.sales.revenue),
  })
}

export const staffSummary: MessageTemplate<StaffSummaryVars> = {
  name: "staff.summary",
  kind: "transactional",
  channels: ["email"],
  // The loader reads the period again from its key
  retry: true,
  email: (vars, brand) =>
    renderEmail(brand, {
      subject: subjectOf(vars),
      preheader: messageText("summary.preheader", { shop: brand.shopName }),
      heading:
        vars.kind === "daily"
          ? messageText("summary.heading_daily", { date: longDate(vars.from) })
          : messageText("summary.heading_weekly", {
              from: shortDate(vars.from),
              to: shortDate(vars.last),
            }),
      blocks: [
        ...(vars.sample
          ? [{ kind: "note" as const, text: messageText("summary.sample_note") }]
          : []),
        ...(vars.sales ? salesBlocks(vars, vars.sales) : []),
        ...attentionBlocks(vars),
        ...tipBlocks(vars),
        ...(vars.links.report
          ? [
              {
                kind: "button" as const,
                label: messageText("summary.report"),
                url: vars.links.report,
              },
            ]
          : []),
        {
          kind: "rich",
          runs: [
            { text: `${messageText("summary.settings_hint")} ` },
            { text: messageText("summary.settings"), href: vars.links.settings },
          ],
        },
      ],
      footer: messageText("footer.summary", { shop: brand.shopName }),
      unsubscribe: vars.links.off
        ? { label: messageText("summary.off"), url: vars.links.off }
        : null,
    }),
  sample: {
    kind: "daily",
    from: "2026-12-02",
    last: "2026-12-02",
    sales: {
      orders: 14,
      previous_orders: 12,
      revenue: 18450,
      previous_revenue: 16470,
      average: 1318,
      previous_average: 1372,
      top: [
        { title: "Örnek ürün A", units: 5, revenue: 4250 },
        { title: "Örnek ürün B", units: 3, revenue: 2970 },
        { title: "Örnek ürün C", units: 2, revenue: 1800 },
      ],
      days: [],
      other_currency_orders: 0,
    },
    new_customers: 3,
    attention: [
      { key: "out_of_stock", count: 3, url: "https://magaza.example/inventory?view=out" },
      {
        key: "open_returns",
        count: 2,
        url: "https://magaza.example/orders/returns?view=requested",
      },
    ],
    tip: null,
    sample: true,
    links: {
      report: "https://magaza.example/reports",
      settings: "https://magaza.example/settings/notifications?part=staff",
      off: null,
    },
  },
}
