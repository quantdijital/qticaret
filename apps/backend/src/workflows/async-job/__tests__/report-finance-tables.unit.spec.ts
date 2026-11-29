import type { FinanceReport } from "../../../api/admin/reports/finance/read"
import type { SalesReport } from "../../../api/admin/dashboard/overview/read"
import { financeTables } from "../types/report-finance-tables"
import { salesTables } from "../types/report-tables"

const report = (payments: FinanceReport["payments"]): FinanceReport =>
  ({
    period: { key: "month", from: "2026-10-01T00:00:00Z", to: "2026-11-01T00:00:00Z" },
    currency_code: "try",
    capped: false,
    vat: [],
    payments,
    chargebacks: [],
    other_currencies: [],
  }) as unknown as FinanceReport

describe("the finance report's file", () => {
  it("names each way to pay as the panel does: a payment marked paid by hand is a manual one", () => {
    const { payments } = financeTables(
      report([
        { method: "paytr", payments: 2, captured: 300, refunded: 0, net: 300 },
        { method: "system", payments: 1, captured: 80, refunded: 0, net: 80 },
      ] as unknown as FinanceReport["payments"])
    )

    expect(payments.slice(1).map((row) => row[0])).toEqual(["PayTR", "Manuel ödeme"])
    expect(JSON.stringify(payments)).not.toMatch(/deneme/i)
  })

  it("puts other currencies on their own sheet, headed with the currency, never in a lira column", () => {
    const { currencies, vat } = financeTables({
      ...report([]),
      other_currencies: [
        {
          currency_code: "usd",
          orders: 2,
          vat: [{ rate: 20, base: "100.00", tax: "20.00", gross: "120.00" }],
          payments: [
            { method: "paytr", payments: 2, captured: "120.00", refunded: "0.00", net: "120.00" },
          ],
          chargebacks: [],
        },
      ],
    })

    expect(vat).toEqual([["KDV oranı (%)", "Matrah (TL)", "KDV (TL)", "Toplam (TL)"]])
    expect(currencies).toContainEqual(["USD: 2 sipariş"])
    expect(currencies).toContainEqual([
      "KDV oranı (%)",
      "Matrah (USD)",
      "KDV (USD)",
      "Toplam (USD)",
    ])
    expect(currencies).toContainEqual([20, 100, 20, 120])
    expect(currencies).toContainEqual(["PayTR", 2, 120, 0, 120])
    expect(JSON.stringify(currencies)).not.toContain("TL)")
  })

  it("leaves the other currencies' sheet empty when every order was in lira", () => {
    expect(financeTables(report([])).currencies).toEqual([])
  })
})

describe("the sales report's file", () => {
  const sales = (other: SalesReport["other_currencies"]): SalesReport =>
    ({
      period: {
        key: "month",
        granularity: "day",
        from: "2026-10-01T00:00:00Z",
        to: "2026-11-01T00:00:00Z",
      },
      currency_code: "try",
      capped: false,
      other_currencies: other,
      totals: {
        sales: { current: "500.00", previous: "0.00" },
        orders: { current: 1, previous: 0 },
        average_order: { current: "500.00", previous: "0.00" },
        units: { current: 1, previous: 0 },
      },
      series: [],
      statuses: {},
      top_products: [],
      categories: [],
      details: {
        brands: [],
        promotions: [],
        sources: [],
        returns: {
          orders: 0,
          returned: 0,
          exchanged: 0,
          return_rate: 0,
          exchange_rate: 0,
          refunded: "0.00",
        },
      },
    }) as unknown as SalesReport

  it("lists each other currency's orders and sales in that currency, the lira summary untouched", () => {
    const tables = salesTables(
      sales([
        { currency_code: "eur", orders: 1, sales: "80.00" },
        { currency_code: "usd", orders: 3, sales: "1250.50" },
      ])
    )

    expect(tables.currencies.slice(0, 3)).toEqual([
      ["Para birimi", "Sipariş", "Ciro (kendi para biriminde)"],
      ["EUR", 1, 80],
      ["USD", 3, 1250.5],
    ])
    expect(tables.summary).toContainEqual(["Ciro (TL)", 500, 0])
  })

  it("has only the header when every order was in lira", () => {
    expect(salesTables(sales([])).currencies).toHaveLength(1)
  })
})
