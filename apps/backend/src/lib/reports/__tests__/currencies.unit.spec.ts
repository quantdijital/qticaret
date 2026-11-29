import { byCurrency, otherCurrencyTotals, splitByCurrency } from "../currencies"

const order = (currency_code: string, total: string, status = "completed") => ({
  currency_code,
  total,
  status,
})

describe("reports by currency (docs/24 D1-3)", () => {
  const orders = [
    order("try", "1000.00"),
    order("usd", "25.50"),
    order("USD", "10.00"),
    order("eur", "40.00"),
    order("usd", "99.00", "canceled"),
    order("TRY", "5.00"),
  ]

  it("keeps the lira numbers to lira orders, any case", () => {
    const { lira, other } = splitByCurrency(orders)
    expect(lira.map((each) => each.total)).toEqual(["1000.00", "5.00"])
    expect(other).toHaveLength(4)
  })

  it("totals the other currencies beside them, each in its own, canceled ones left out", () => {
    expect(otherCurrencyTotals(orders)).toEqual([
      { currency_code: "eur", orders: 1, sales: "40.00" },
      { currency_code: "usd", orders: 2, sales: "35.50" },
    ])
    expect(otherCurrencyTotals([order("try", "1.00")])).toEqual([])
  })

  it("groups orders by currency, by code", () => {
    expect(byCurrency(orders).map(([code, rows]) => [code, rows.length])).toEqual([
      ["eur", 1],
      ["try", 2],
      ["usd", 3],
    ])
  })
})
