import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { MerchantEnglishSource } from "./merchant-english-source"

const fetchMock = vi.hoisted(() => vi.fn())
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast: toastMock }))

function renderSource(source: { enabled: boolean; foreign_sales: boolean }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MerchantEnglishSource source={source} />
    </QueryClientProvider>
  )
}

describe("MerchantEnglishSource (docs/24 C9, D1-7)", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    toastMock.success.mockReset()
  })

  it("cannot be turned on while the shop does not sell abroad", () => {
    renderSource({ enabled: false, foreign_sales: false })
    expect(screen.getByRole("switch", { name: "İngilizce veri kaynağı" })).toBeDisabled()
    expect(screen.getByText("Yurt dışı satış açık olmadan açılamaz.")).toBeInTheDocument()
  })

  it("turns on once the shop sells abroad", async () => {
    fetchMock.mockResolvedValue({ section: "marketing", values: {}, version: 2 })
    renderSource({ enabled: false, foreign_sales: true })
    const toggle = screen.getByRole("switch", { name: "İngilizce veri kaynağı" })
    expect(toggle).toBeEnabled()
    await userEvent.click(toggle)
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/platform-settings/marketing", {
        method: "POST",
        body: { merchant_en_enabled: true },
      })
    })
    expect(toastMock.success).toHaveBeenCalled()
  })

  it("can always be turned off, even after foreign sales stopped", async () => {
    fetchMock.mockResolvedValue({ section: "marketing", values: {}, version: 3 })
    renderSource({ enabled: true, foreign_sales: false })
    const toggle = screen.getByRole("switch", { name: "İngilizce veri kaynağı" })
    expect(toggle).toBeEnabled()
    await userEvent.click(toggle)
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/platform-settings/marketing", {
        method: "POST",
        body: { merchant_en_enabled: false },
      })
    })
  })
})
