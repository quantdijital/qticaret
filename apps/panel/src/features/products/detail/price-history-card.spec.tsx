import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { PriceHistory } from "@/features/products/api/price-history"
import { formatMoney } from "@qticaret/admin-ui/lib/format"
import { PriceHistoryCard } from "./price-history-card"
import { HISTORY, SARI } from "./product-fixtures"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))

const DOLLARS: PriceHistory = {
  ...HISTORY,
  currency_code: "usd",
  currencies: ["try", "usd"],
  variants: [
    {
      ...SARI,
      display: {
        current: "24.99",
        regular: "30.99",
        before: "29.99",
        lowest_before: "29.99",
        on_sale: true,
        since: null,
        basis: "history",
      },
    },
  ],
}

function renderCard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <PriceHistoryCard productId="prod_1" />
    </QueryClientProvider>
  )
}

const asked = () =>
  fetchMock.mock.calls.map(
    (call) => (call[1] as { query: { currency_code: string } }).query.currency_code
  )

/** docs/24 §3 D2-2: the price history per currency, one tab each. */
describe("the price history card's currencies", () => {
  beforeEach(() => {
    fetchMock.mockReset()
  })

  it("shows no currency tabs in a lira-only shop", async () => {
    fetchMock.mockResolvedValue(HISTORY)
    renderCard()
    expect(await screen.findByText(/Mağazada .* üstü çizili/)).toBeInTheDocument()
    expect(screen.queryByRole("group", { name: "Para birimi" })).not.toBeInTheDocument()
    expect(asked()).toEqual(["try"])
  })

  it("reads the dollar history in dollars when its tab is picked", async () => {
    fetchMock.mockImplementation((_url: string, { query }: { query: { currency_code: string } }) =>
      Promise.resolve(
        query.currency_code === "usd" ? DOLLARS : { ...HISTORY, currencies: ["try", "usd"] }
      )
    )
    renderCard()
    const tab = await screen.findByRole("radio", { name: "USD" })
    expect(screen.getByRole("radio", { name: "TL" })).toBeChecked()
    await userEvent.click(tab)
    expect(
      await screen.findByText(new RegExp(formatMoney("29.99", "usd").replace(/\$/u, "\\$")))
    ).toBeInTheDocument()
    expect(screen.getByText(/her gün kurla yeniden hesaplanır/)).toBeInTheDocument()
    expect(asked()).toEqual(["try", "usd"])
  })
})
