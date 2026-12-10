import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { PriceOverrideDialog } from "@/features/marketplaces/components/price-override-dialog"

const sdkFetch = vi.hoisted(() => vi.fn())
vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: sdkFetch } } }))

const listing = {
  variant_id: "v1",
  title: "Şef bıçağı",
  sku: null,
  status: "active",
  price_override: { sale_price: 129_950 },
  base_price: 120_000,
  price: 129_950,
  last_sent_price: 129_950,
}

function answer(row: Record<string, unknown>) {
  sdkFetch.mockImplementation((path: string) =>
    Promise.resolve(
      path.endsWith("/listing-settings")
        ? { settings: { vat_rate: 20, cargo_company_id: null } }
        : { listings: [row] }
    )
  )
}

function renderDialog() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <PriceOverrideDialog
        channel="trendyol"
        product={{ id: "prod_1", title: "Şef bıçağı" }}
        onClose={vi.fn()}
      />
    </QueryClientProvider>
  )
}

beforeEach(() => {
  sdkFetch.mockReset()
})

describe("PriceOverrideDialog: the kept marketplace list price (review D4)", () => {
  it("says the list price is kept, how much and for how many days", async () => {
    answer({ ...listing, marketplace_list_price: 149_900, marketplace_list_days_left: 7 })
    renderDialog()
    const line = await screen.findByTestId("kept-list-price")
    expect(line).toHaveTextContent("Pazaryerindeki liste fiyatı korunuyor")
    expect(line).toHaveTextContent("7 gün daha")
    expect(line.textContent).toMatch(/1\.499/)
  })

  it("says nothing once none is kept", async () => {
    answer({ ...listing, marketplace_list_price: null, marketplace_list_days_left: null })
    renderDialog()
    await screen.findByText("Şef bıçağı")
    expect(screen.queryByTestId("kept-list-price")).toBeNull()
  })
})
