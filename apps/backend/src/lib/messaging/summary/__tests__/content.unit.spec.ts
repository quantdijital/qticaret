import type { Insight } from "../../../insights/types"
import { STAFF_ROLES, decide } from "../../../staff/permissions"
import type { StaffRole } from "../../../staff/permissions"
import type * as Permissions from "../../../staff/permissions"
import {
  ATTENTION_ROUTES,
  CUSTOMERS_ROUTE,
  SALES_ROUTE,
  isQuiet,
  summaryFor,
  tipFor,
} from "../content"
import type { SummaryFacts } from "../content"
import { dailyPeriod } from "../period"

/**
 * The summary's parts by role: each kept only where the role may GET its
 * panel route, the same rule (`decide`) the reports and the dashboard use.
 */

jest.mock("../../../staff/permissions", () => {
  const actual = jest.requireActual<typeof Permissions>("../../../staff/permissions")
  return { ...actual, decide: jest.fn(actual.decide) }
})

const decideMock = decide as jest.MockedFunction<typeof decide>
const realDecide = jest.requireActual<typeof Permissions>("../../../staff/permissions").decide

const period = dailyPeriod(new Date("2026-12-03T05:00:00Z"))
const options = { panel: "https://panel.example", off: null, sample: false, tip: true }

const insight = (key: string, facts: Record<string, unknown>): Insight =>
  ({ key, severity: "warn", facts }) as unknown as Insight

const facts: SummaryFacts = {
  sales: {
    orders: 4,
    previous_orders: 2,
    revenue: 1000,
    previous_revenue: 500,
    average: 250,
    previous_average: 250,
    top: [{ title: "Ürün A", units: 2, revenue: 600 }],
    days: [],
    other_currency_orders: 0,
  },
  new_customers: 3,
  counts: { out_of_stock: 2, to_ship: 0, open_returns: 1, unread_contact: undefined },
  marketplace: [
    { channel: "trendyol", name: "Trendyol", count: 5 },
    { channel: "hepsiburada", name: "Hepsiburada", count: 0 },
  ],
  insights: [insight("search_zero", { zero_results: 7 })],
  late_before: "2026-11-30",
  incomplete: false,
}

afterEach(() => decideMock.mockImplementation(realDecide))

/** A role closed to the routes given, otherwise as the real rules say. */
const closing = (...routes: string[]) =>
  decideMock.mockImplementation((role, method, path) =>
    routes.some((route) => path === route)
      ? { allowed: false, reason: "private" }
      : realDecide(role, method, path)
  )

describe("summaryFor", () => {
  it("gives an owner every part, links made absolute, zero and unknown counts left out", () => {
    const vars = summaryFor(facts, "owner", period, options)
    expect(vars.sales?.orders).toBe(4)
    expect(vars.new_customers).toBe(3)
    expect(vars.attention).toEqual([
      { key: "out_of_stock", count: 2, url: "https://panel.example/inventory?view=out" },
      {
        key: "open_returns",
        count: 1,
        url: "https://panel.example/orders/returns?view=requested",
      },
      {
        key: "marketplace_issues",
        count: 5,
        channel: "Trendyol",
        url: "https://panel.example/settings/marketplaces/trendyol?part=issues",
      },
    ])
    expect(vars.tip).toEqual({
      key: "search_zero",
      values: { count: 7 },
      url: "https://panel.example/reports/search",
    })
    expect(vars.links).toEqual({
      report: "https://panel.example/reports?from=2026-12-02&to=2026-12-02",
      settings: "https://panel.example/settings/notifications?part=staff",
      off: null,
    })
    expect(vars).toMatchObject({ kind: "daily", from: "2026-12-02", last: "2026-12-02" })
  })

  it("drops sales, the report link and the tips on sales for a role closed to the sales report", () => {
    closing(SALES_ROUTE)
    const vars = summaryFor(facts, "readonly", period, options)
    expect(vars.sales).toBeNull()
    expect(vars.links.report).toBeNull()
    expect(tipFor([insight("sales_down", { change: -0.3 })], "readonly")).toBeNull()
  })

  it("drops new customers for a role closed to the customer report", () => {
    closing(CUSTOMERS_ROUTE)
    expect(summaryFor(facts, "operations", period, options).new_customers).toBeNull()
  })

  it("drops a count whose list the role may not read, and a marketplace's issues", () => {
    closing(ATTENTION_ROUTES.out_of_stock, "/admin/marketplaces/trendyol/issues")
    const keys = summaryFor(facts, "operations", period, options).attention.map((line) => line.key)
    expect(keys).toEqual(["open_returns"])
  })

  it("leaves the tip out when the mail carries none", () => {
    expect(summaryFor(facts, "owner", period, { ...options, tip: false }).tip).toBeNull()
  })

  it.each(STAFF_ROLES.map((role) => [role] as const))(
    "%s reads exactly what lib/staff `decide` lets it GET",
    (role: StaffRole) => {
      const vars = summaryFor(facts, role, period, options)
      const may = (route: string) => realDecide(role, "GET", route).allowed
      expect(vars.sales !== null).toBe(may(SALES_ROUTE))
      expect(vars.new_customers !== null).toBe(may(CUSTOMERS_ROUTE))
      expect(vars.attention.some((line) => line.key === "out_of_stock")).toBe(
        may(ATTENTION_ROUTES.out_of_stock)
      )
    }
  )
})

describe("tipFor", () => {
  it("words the first ranked warning a tip knows, with its numbers only", () => {
    const tip = tipFor(
      [
        insight("unknown_kind", { x: 1 }),
        { ...insight("idle_stock", { items: 4, idle_days: 60 }), severity: "info" },
        insight("product_drop", { title: "Ürün B", change: -0.42 }),
      ],
      "owner"
    )
    expect(tip).toEqual({
      key: "product_drop",
      values: { title: "Ürün B", change: 42 },
      url: "/reports/products",
    })
  })
})

describe("isQuiet", () => {
  const base = summaryFor(facts, "owner", period, options)

  it("is quiet with no orders and nothing waiting", () => {
    expect(
      isQuiet({ ...base, sales: base.sales && { ...base.sales, orders: 0 }, attention: [] })
    ).toBe(true)
    expect(isQuiet({ ...base, sales: null, attention: [] })).toBe(true)
  })

  it("is not quiet with an order or a waiting line", () => {
    expect(isQuiet({ ...base, attention: [] })).toBe(false)
    expect(isQuiet({ ...base, sales: null })).toBe(false)
  })
})
