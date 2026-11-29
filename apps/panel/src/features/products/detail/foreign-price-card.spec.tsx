import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { ForeignPrices } from "@/features/products/api/foreign-prices"
import { centsOf, foreignPricesShown, typedOf } from "@/features/products/foreign-price"
import { ForeignPriceCard } from "./foreign-price-card"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const read = (manual: number | null, sales = true): ForeignPrices => ({
  currency_code: "usd",
  international_sales: sales,
  rate_date: "2026-11-27",
  variants: [{ id: "variant_1", title: "Tek", sku: null, rate_price: 25.99, manual }],
})

function renderCard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <ForeignPriceCard productId="prod_1" />
    </QueryClientProvider>
  )
}

/** docs/24 D2-1: the price abroad, from the rate or set by hand. */
describe("ForeignPriceCard", () => {
  beforeEach(() => {
    fetchMock.mockReset()
  })

  it("shows the rate's price, saves a hand-set price in cents and goes back to the rate", async () => {
    fetchMock.mockImplementation((_url: string, init?: { method?: string }) =>
      Promise.resolve(
        init?.method === "POST" ? read(19.99) : init?.method === "DELETE" ? read(null) : read(null)
      )
    )
    renderCard()
    const field = await screen.findByLabelText("Elle fiyat (USD)")
    expect(screen.getByText(/Kurla: \$25[.,]99|Kurla: 25,99 \$/)).toBeInTheDocument()

    await userEvent.type(field, "0")
    await userEvent.click(screen.getByRole("button", { name: "Kaydet" }))
    expect(
      screen.getByText("Sıfırdan büyük, en çok iki ondalıklı bir fiyat girin (ör. 19,99).")
    ).toBeInTheDocument()

    await userEvent.clear(field)
    await userEvent.type(field, "19,99")
    await userEvent.click(screen.getByRole("button", { name: "Kaydet" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/products/prod_1/foreign-prices/variant_1", {
        method: "POST",
        body: { currency_code: "usd", amount: 1999 },
      })
    })

    await userEvent.click(await screen.findByRole("button", { name: "Kur fiyatına dön" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/products/prod_1/foreign-prices/variant_1", {
        method: "DELETE",
        query: { currency_code: "usd" },
      })
    })
    await waitFor(() => {
      expect(screen.getByLabelText("Elle fiyat (USD)")).toHaveValue("")
    })
  })

  it("shows nothing while the shop does not sell abroad and no hand-set price is stored", async () => {
    fetchMock.mockResolvedValue(read(null, false))
    const { container } = renderCard()
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalled()
    })
    expect(container).toBeEmptyDOMElement()
  })
})

describe("foreign price helpers", () => {
  it("reads a typed price as whole cents", () => {
    expect(centsOf("19,99")).toBe(1999)
    expect(centsOf("19.9")).toBe(1990)
    expect(centsOf(" 20 ")).toBe(2000)
    expect(centsOf("0")).toBeNull()
    expect(centsOf("1,999")).toBeNull()
    expect(centsOf("-5")).toBeNull()
    expect(centsOf("abc")).toBeNull()
  })

  it("writes an amount as typed in Turkish", () => {
    expect(typedOf(19.9)).toBe("19,90")
    expect(typedOf(null)).toBe("")
  })

  it("is shown while selling abroad or while a hand-set price is stored", () => {
    expect(foreignPricesShown(read(null))).toBe(true)
    expect(foreignPricesShown(read(5, false))).toBe(true)
    expect(foreignPricesShown(read(null, false))).toBe(false)
    expect(foreignPricesShown(undefined)).toBe(false)
  })
})
