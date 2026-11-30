import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { ShopNoChip } from "./shop-no-chip"

function renderChip(shopNo: string | null) {
  vi.stubGlobal(
    "fetch",
    vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ turnstile: { site_key: null }, shop_no: shopNo }))
      )
    )
  )
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <ShopNoChip />
    </QueryClientProvider>
  )
}

describe("ShopNoChip (Ayarlar › Mağaza profili)", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("shows the shop's Mağaza No read-only and copies it", async () => {
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
    renderChip("482913")

    expect(await screen.findByText("482913")).toBeInTheDocument()
    expect(screen.getByText("Mağaza No")).toBeInTheDocument()
    expect(screen.queryByRole("textbox")).toBeNull()
    await userEvent.click(screen.getByRole("button", { name: "Mağaza No'yu kopyala" }))
    expect(writeText).toHaveBeenCalledWith("482913")
  })

  it("shows nothing while the shop has no number (not connected to the platform)", async () => {
    const { container } = renderChip(null)
    await vi.waitFor(() => {
      expect(vi.mocked(fetch)).toHaveBeenCalled()
    })
    expect(container).toBeEmptyDOMElement()
  })
})
