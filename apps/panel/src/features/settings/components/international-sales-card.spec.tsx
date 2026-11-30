import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { InternationalSettings } from "@/features/settings/international"
import { InternationalSalesCard } from "./international-sales-card"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const SAVED: InternationalSettings = {
  international_sales: false,
  currency: "usd",
  countries: null,
  card_provider: "paytr",
  rate_type: "forex_selling",
  margin_percent: 0,
  rounding: "ninety_nine",
  etgb_limit_warning: false,
}

const URL = "/admin/platform-settings/international"

function renderCard(ready: boolean) {
  fetchMock.mockImplementation(
    (url: string, init?: { method?: string; body?: Partial<InternationalSettings> }) =>
      Promise.resolve(
        url === "/admin/features"
          ? {
              features: [
                {
                  key: "sales.international_ready",
                  default: false,
                  owner: "platform",
                  enabled: ready,
                },
              ],
            }
          : { section: "international", values: { ...SAVED, ...init?.body }, version: 1 }
      )
  )
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <InternationalSalesCard />
    </QueryClientProvider>
  )
}

const posted = () =>
  fetchMock.mock.calls.filter(
    ([url, init]) => url === URL && (init as { method?: string } | undefined)?.method === "POST"
  )

/** docs/24 D1-5: the "Yurt dışı satış" card over the section PR #540 added. */
describe("InternationalSalesCard", () => {
  beforeEach(() => {
    fetchMock.mockReset()
  })

  it("keeps the switch off and says why while the platform has not allowed it", async () => {
    renderCard(false)
    const sales = await screen.findByRole("switch", { name: "Yurt dışı satış" })
    expect(sales).toBeDisabled()
    expect(sales).not.toBeChecked()
    expect(screen.getByText(/Şimdilik açılamaz/)).toBeInTheDocument()

    // The other settings are saved ahead, the sale itself never asked for
    const margin = screen.getByRole("textbox", { name: "Marj" })
    await userEvent.clear(margin)
    await userEvent.type(margin, "2,5")
    await userEvent.click(screen.getByRole("button", { name: "Kaydet" }))
    await waitFor(() => {
      expect(posted()).toHaveLength(1)
    })
    expect(posted()[0]?.[1]).toMatchObject({
      method: "POST",
      body: { international_sales: false, margin_percent: 2.5, countries: null },
    })
  })

  it("turns foreign sales on once allowed, with the countries named", async () => {
    renderCard(true)
    const sales = await screen.findByRole("switch", { name: "Yurt dışı satış" })
    expect(sales).toBeEnabled()
    await userEvent.click(sales)
    await userEvent.click(screen.getByRole("switch", { name: "Türkiye hariç tüm ülkeler" }))

    const countries = screen.getByRole("textbox", { name: "Ülkeler" })
    await userEvent.type(countries, "DE, TR")
    await userEvent.click(screen.getByRole("button", { name: "Kaydet" }))
    expect(await screen.findByText(/Türkiye yurt dışı bölgesine eklenemez/)).toBeInTheDocument()
    expect(posted()).toHaveLength(0)

    await userEvent.clear(countries)
    await userEvent.type(countries, "de, US")
    await userEvent.click(screen.getByRole("button", { name: "Kaydet" }))
    await waitFor(() => {
      expect(posted()).toHaveLength(1)
    })
    expect(posted()[0]?.[1]).toMatchObject({
      body: { international_sales: true, countries: ["de", "us"] },
    })
  })

  it("turns the ETGB limit warning on, off by default (docs/24 D2-5)", async () => {
    renderCard(false)
    const etgb = await screen.findByRole("switch", { name: "ETGB sınırı uyarısı" })
    expect(etgb).toBeEnabled()
    expect(etgb).not.toBeChecked()
    expect(screen.getByText(/30\.000 €, 600 kg/)).toBeInTheDocument()
    await userEvent.click(etgb)
    await userEvent.click(screen.getByRole("button", { name: "Kaydet" }))
    await waitFor(() => {
      expect(posted()).toHaveLength(1)
    })
    expect(posted()[0]?.[1]).toMatchObject({ body: { etgb_limit_warning: true } })
  })

  it("refuses a margin past 100 and puts back what was saved with the red Vazgeç", async () => {
    renderCard(true)
    const margin = await screen.findByRole("textbox", { name: "Marj" })
    await userEvent.clear(margin)
    await userEvent.type(margin, "150")
    await userEvent.click(screen.getByRole("button", { name: "Kaydet" }))
    expect(await screen.findByText(/0 ile 100 arasında/)).toBeInTheDocument()

    const cancel = screen.getByRole("button", { name: "Vazgeç" })
    expect(cancel.className).toContain("text-destructive-text")
    await userEvent.click(cancel)
    expect(margin).toHaveValue("0")
    expect(posted()).toHaveLength(0)
  })
})
