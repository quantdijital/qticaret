import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { pauseFaceOf } from "@/features/marketplaces/channel-api"
import { ChannelPauseCard } from "./channel-pause-card"

const fetchMock = vi.hoisted(() => vi.fn())
const canMock = vi.hoisted(() => vi.fn(() => true))

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("@/features/auth/api/staff", () => ({ useCan: canMock }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const statusOf = (state: string, bound = "here") => ({
  status: { state, bound, syncs: [], open_issues: 0 },
})

function renderCard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <ChannelPauseCard channel="trendyol" />
    </QueryClientProvider>
  )
}

beforeEach(() => {
  fetchMock.mockReset()
  canMock.mockReturnValue(true)
})

describe("ChannelPauseCard (adr/0092 §7)", () => {
  it("pauses with stock sent as 0 by default, after asking", async () => {
    fetchMock.mockImplementation((path: string) =>
      Promise.resolve(path.endsWith("/status") ? statusOf("active") : { state: "paused_zero" })
    )
    renderCard()
    await userEvent.click(await screen.findByRole("button", { name: "Duraklat" }))
    expect(screen.getByRole("radio", { name: /Stoğu 0'la ve durdur/ })).toBeChecked()
    await userEvent.click(screen.getByRole("button", { name: "Kanalı duraklat" }))
    expect(fetchMock).toHaveBeenCalledWith("/admin/marketplaces/trendyol/pause", {
      method: "POST",
      body: { mode: "zero" },
    })
  })

  it("resumes a paused channel after asking", async () => {
    fetchMock.mockImplementation((path: string) =>
      Promise.resolve(path.endsWith("/status") ? statusOf("paused") : { state: "active" })
    )
    renderCard()
    await userEvent.click(await screen.findByRole("button", { name: "Sürdür" }))
    const buttons = screen.getAllByRole("button", { name: "Sürdür" })
    const confirm = buttons.at(-1)
    if (!confirm) {
      throw new Error("no confirm button")
    }
    await userEvent.click(confirm)
    expect(fetchMock).toHaveBeenCalledWith("/admin/marketplaces/trendyol/resume", {
      method: "POST",
      body: {},
    })
  })

  it("shows nothing to a member who may not change settings", async () => {
    canMock.mockReturnValue(false)
    fetchMock.mockResolvedValue(statusOf("active"))
    const { container } = renderCard()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(container).toBeEmptyDOMElement()
  })

  it("offers nothing on a channel stopped by the plan or the keys", () => {
    expect(pauseFaceOf("suspended_plan")).toBe("stopped")
    expect(pauseFaceOf("suspended_auth")).toBe("stopped")
    expect(pauseFaceOf("paused_zero")).toBe("paused")
    expect(pauseFaceOf("active")).toBe("running")
  })
})
