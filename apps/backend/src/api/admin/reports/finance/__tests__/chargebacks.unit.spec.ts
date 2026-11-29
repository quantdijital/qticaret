import { splitByCurrency } from "../../../../../lib/reports/currencies"
import { chargebackRows, otherCurrencyParts } from "../chargebacks"
import type { ChargebackRecord } from "../chargebacks"

const dispute = (id: string, order_id: string, amount: number): ChargebackRecord => ({
  id,
  order_id,
  provider: "iyzico",
  reason: "fraud",
  status: "open",
  amount,
  created_at: "2026-11-10T09:00:00.000Z",
  due_at: null,
})

const orders = new Map([
  ["order_try", { display_id: 7, currency_code: "try" }],
  ["order_usd", { display_id: 8, currency_code: "USD" }],
])

describe("finance report chargebacks by currency", () => {
  it("gives each dispute its order's currency, lira when the order is gone", () => {
    const rows = chargebackRows(
      [
        dispute("cb_1", "order_try", 12_500),
        dispute("cb_2", "order_usd", 4_000),
        dispute("cb_3", "order_gone", 100),
      ],
      orders
    )

    expect(
      rows.map((row) => [row.id, row.order_display_id, row.currency_code, row.amount])
    ).toEqual([
      ["cb_1", 7, "try", "125.00"],
      ["cb_2", 8, "usd", "40.00"],
      ["cb_3", null, "try", "1.00"],
    ])
  })

  it("keeps lira disputes in the lira list and the rest beside them, never added in", () => {
    const { lira, other } = splitByCurrency(
      chargebackRows(
        [dispute("cb_1", "order_try", 12_500), dispute("cb_2", "order_usd", 4_000)],
        orders
      )
    )
    const parts = otherCurrencyParts([], other)

    expect(lira.map((row) => row.id)).toEqual(["cb_1"])
    expect(parts).toEqual([
      {
        currency_code: "usd",
        orders: 0,
        vat: [],
        payments: [],
        chargebacks: [expect.objectContaining({ id: "cb_2", amount: "40.00" })],
      },
    ])
  })

  it("lists a currency's sales and its disputes together", () => {
    const eur = { id: "o_eur", status: "completed", currency_code: "eur", total: 0 }
    const parts = otherCurrencyParts([eur], [])

    expect(parts).toEqual([
      expect.objectContaining({ currency_code: "eur", orders: 1, chargebacks: [] }),
    ])
  })
})
