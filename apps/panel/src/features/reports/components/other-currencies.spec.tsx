import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import "@/lib/i18n"
import { OtherCurrencies } from "./other-currencies"
import { financeCurrencyRows } from "./other-currency-rows"

const inCurrency = (amount: number, currency: string) =>
  new Intl.NumberFormat("tr-TR", { style: "currency", currency }).format(amount)

describe("OtherCurrencies", () => {
  it("draws nothing when every order was in lira", () => {
    const { container } = render(<OtherCurrencies rows={[]} />)
    expect(container).toBeEmptyDOMElement()

    const missing = render(<OtherCurrencies rows={undefined} />)
    expect(missing.container).toBeEmptyDOMElement()
  })

  it("lists each currency's orders and sales in that currency", () => {
    render(
      <OtherCurrencies
        rows={[
          { currency_code: "eur", orders: 1, sales: "80.00" },
          { currency_code: "usd", orders: 3, sales: "1250.50" },
        ]}
      />
    )

    expect(screen.getByText("Diğer para birimleri")).toBeInTheDocument()
    const usd = screen.getByRole("row", { name: /USD/ })
    expect(within(usd).getByText("3")).toBeInTheDocument()
    expect(within(usd).getByText(inCurrency(1250.5, "USD"))).toBeInTheDocument()
    const eur = screen.getByRole("row", { name: /EUR/ })
    expect(within(eur).getByText(inCurrency(80, "EUR"))).toBeInTheDocument()
    expect(screen.queryByText(/₺/)).not.toBeInTheDocument()
    expect(screen.queryByText("Net tahsilat")).not.toBeInTheDocument()
  })

  it("shows the finance report's VAT and net collected beside the sales", () => {
    render(
      <OtherCurrencies
        rows={financeCurrencyRows([
          {
            currency_code: "usd",
            orders: 2,
            vat: [
              { tax: "20.00", gross: "120.00" },
              { tax: "1.00", gross: "11.00" },
            ],
            payments: [{ net: "100.00" }, { net: "30.00" }],
          },
        ])}
      />
    )

    const usd = screen.getByRole("row", { name: /USD/ })
    expect(within(usd).getByText(inCurrency(131, "USD"))).toBeInTheDocument()
    expect(within(usd).getByText(inCurrency(21, "USD"))).toBeInTheDocument()
    expect(within(usd).getByText(inCurrency(130, "USD"))).toBeInTheDocument()
    expect(screen.getByText("Net tahsilat")).toBeInTheDocument()
  })
})

describe("financeCurrencyRows", () => {
  it("sums a currency's own tables, never another currency's", () => {
    expect(
      financeCurrencyRows([
        { currency_code: "eur", orders: 1, vat: [{ tax: "2.00", gross: "12.00" }], payments: [] },
        { currency_code: "usd", orders: 0, vat: [], payments: [{ net: "5.00" }] },
      ])
    ).toEqual([
      { currency_code: "eur", orders: 1, sales: "12.00", tax: "2.00", net: "0.00" },
      { currency_code: "usd", orders: 0, sales: "0.00", tax: "0.00", net: "5.00" },
    ])
  })
})
