import { withMessageLocale } from "../../locale"
import type { Brand } from "../index"
import { changeText, moneyText, staffSummary } from "../staff-summary"
import type { StaffSummaryVars } from "../staff-summary"

/**
 * The summary e-mail's words, fixed data in Turkish and English: the text
 * twin kept as a snapshot. Counts, lira and product names only; the bars
 * are table cells, nothing loaded from elsewhere.
 */

const brand: Brand = {
  shopName: "Örnek Mağaza",
  logoUrl: null,
  color: "#2f6feb",
  contactEmail: "destek@shop.example",
  contactPhone: null,
  storefrontUrl: "https://shop.example",
}

const PANEL = "https://panel.example"

const weekly: StaffSummaryVars = {
  kind: "weekly",
  from: "2026-11-30",
  last: "2026-12-06",
  sales: {
    orders: 42,
    previous_orders: 35,
    revenue: 51230.4,
    previous_revenue: 48000,
    average: 1219.77,
    previous_average: 1371.43,
    top: [
      { title: "Şef bıçağı 20 cm", units: 9, revenue: 13500 },
      { title: "Bileme taşı", units: 6, revenue: 3600 },
    ],
    days: [
      { day: "2026-11-30", revenue: 6000 },
      { day: "2026-12-01", revenue: 9000 },
      { day: "2026-12-02", revenue: 0 },
      { day: "2026-12-03", revenue: 12000 },
      { day: "2026-12-04", revenue: 7230.4 },
      { day: "2026-12-05", revenue: 10000 },
      { day: "2026-12-06", revenue: 7000 },
    ],
    other_currency_orders: 2,
  },
  new_customers: 5,
  attention: [
    { key: "late_shipments", count: 2, url: `${PANEL}/orders?stage=to_ship&to=2026-12-01` },
    { key: "out_of_stock", count: 3, url: `${PANEL}/inventory?view=out` },
    {
      key: "marketplace_issues",
      count: 4,
      channel: "Trendyol",
      url: `${PANEL}/settings/marketplaces/trendyol?part=issues`,
    },
  ],
  tip: { key: "search_zero", values: { count: 7 }, url: `${PANEL}/reports/search` },
  sample: false,
  links: {
    report: `${PANEL}/reports?from=2026-11-30&to=2026-12-06`,
    settings: `${PANEL}/settings/notifications?part=staff`,
    off: "https://api.shop.example/summary-email/off?t=user_01JABCDEFGHJKMNPQRSTVWXYZ0.mac",
  },
}

const daily: StaffSummaryVars = {
  ...weekly,
  kind: "daily",
  from: "2026-12-02",
  last: "2026-12-02",
  sales: weekly.sales && { ...weekly.sales, days: [] },
  tip: null,
  sample: true,
}

const render = (locale: "tr" | "en", vars: StaffSummaryVars) => {
  const mail = withMessageLocale(locale, () => staffSummary.email?.(vars, brand))
  if (!mail) {
    throw new Error("staff.summary renders no e-mail")
  }
  return mail
}

describe("staff.summary", () => {
  it.each(["tr", "en"] as const)("weekly text in %s", (locale) => {
    const mail = render(locale, weekly)
    expect(`${mail.subject}\n---\n${mail.text}`).toMatchSnapshot()
  })

  it.each(["tr", "en"] as const)("daily sample text in %s", (locale) => {
    const mail = render(locale, daily)
    expect(`${mail.subject}\n---\n${mail.text}`).toMatchSnapshot()
  })

  it("says a quiet day plainly, without sales lines", () => {
    const mail = render("tr", {
      ...daily,
      sample: false,
      sales: daily.sales && { ...daily.sales, orders: 0, top: [] },
      attention: [],
    })
    expect(mail.text).not.toContain("Şef bıçağı")
  })

  it("draws the week's bars as table cells, nothing loaded from elsewhere", () => {
    const { html } = render("tr", weekly)
    expect(html).not.toMatch(/<img\b/i)
    expect(html).not.toMatch(/url\(|src="http/i)
    expect(html).toContain('width="100%"')
  })

  it("leaves out what a role may not read: no sales, no report link", () => {
    const mail = render("tr", {
      ...weekly,
      sales: null,
      new_customers: null,
      links: {
        ...weekly.links,
        report: null,
      },
    })
    expect(mail.text).not.toContain("51.230")
    expect(mail.text).not.toContain("/reports?from=")
  })

  it("carries the way out link only when there is one", () => {
    expect(render("tr", weekly).html).toContain("/summary-email/off?t=")
    expect(render("tr", { ...weekly, links: { ...weekly.links, off: null } }).html).not.toContain(
      "/summary-email/off"
    )
  })

  it("renders its own sample", () => {
    expect(render("tr", staffSummary.sample).subject.length).toBeGreaterThan(0)
  })
})

describe("number words", () => {
  it("writes lira in each language's digit groups", () => {
    expect(withMessageLocale("tr", () => moneyText(18450.4))).toBe("18.450 TL")
    expect(withMessageLocale("en", () => moneyText(18450.6))).toBe("18,451 TL")
  })

  it("writes the change against before, null with nothing before", () => {
    expect(withMessageLocale("tr", () => changeText(112, 100))).toBe("+%12")
    expect(withMessageLocale("en", () => changeText(88, 100))).toBe("−12%")
    expect(withMessageLocale("en", () => changeText(100, 100))).toBe("±0%")
    expect(changeText(5, 0)).toBeNull()
  })
})
