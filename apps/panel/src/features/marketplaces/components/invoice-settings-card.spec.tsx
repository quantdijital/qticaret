import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { InvoiceSettingsCard } from "./invoice-settings-card"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("@qticaret/admin-ui/patterns/leave-guard", () => ({ LeaveGuard: () => null }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const settings = (fields: Record<string, unknown> = {}) => ({
  settings: { invoice_by: "external", invoice_delivery: "link" },
  invoice_deliveries: ["file"],
  invoice_link_ready: false,
  ...fields,
})

function renderCard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <InvoiceSettingsCard channel="trendyol" />
    </QueryClientProvider>
  )
}

beforeEach(() => {
  fetchMock.mockReset()
})

describe("InvoiceSettingsCard (T-P7b)", () => {
  it("saves our e-invoice with a file, the link closed when it cannot be made", async () => {
    fetchMock.mockResolvedValue(settings())
    renderCard()

    expect(await screen.findByText(/Yurt dışına giden/)).toBeInTheDocument()
    expect(screen.queryByTestId("invoice-delivery-link")).toBeNull()
    await userEvent.click(screen.getByRole("radio", { name: /E-fatura modülümüzle kesilsin/ }))
    expect(screen.getByRole("radio", { name: /Kalıcı bağlantı/ })).toBeDisabled()
    await userEvent.click(screen.getByRole("radio", { name: /PDF dosyası/ }))
    await userEvent.click(screen.getByRole("button", { name: "Kaydet" }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/marketplaces/trendyol/listing-settings", {
        method: "POST",
        body: { invoice_by: "ours", invoice_delivery: "file" },
      })
    })
  })

  it("puts the choice back with Vazgeç", async () => {
    fetchMock.mockResolvedValue(settings())
    renderCard()

    await userEvent.click(
      await screen.findByRole("radio", { name: /E-fatura modülümüzle kesilsin/ })
    )
    await userEvent.click(screen.getByRole("button", { name: "Vazgeç" }))
    expect(screen.getByRole("radio", { name: /Dışarıda keserim/ })).toBeChecked()
    expect(screen.queryByRole("button", { name: "Kaydet" })).toBeNull()
  })
})
