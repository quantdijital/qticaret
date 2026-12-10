import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { AiCreditsWallet } from "@/features/ai/api/credits"
import { wallet } from "@/features/settings/components/ai-credits.fixtures"
import { AiCreditsLowBanner } from "./ai-credits-low-banner"

const sdkFetch = vi.hoisted(() => vi.fn())
const staff = vi.hoisted(() => ({ role: "owner" }))

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: sdkFetch } } }))
vi.mock("@/features/auth/api/staff", () => ({ useStaff: () => staff }))

const low = (changes: Partial<AiCreditsWallet> = {}) =>
  wallet({ alert: { level: "low", threshold: 50 }, ...changes })

function renderBanner(answer: unknown) {
  sdkFetch.mockResolvedValue(answer)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <AiCreditsLowBanner />
    </QueryClientProvider>
  )
}

const settled = async () => {
  await waitFor(() => {
    expect(sdkFetch).toHaveBeenCalledWith("/admin/ai/credits")
  })
  await new Promise((resolve) => setTimeout(resolve, 20))
}

beforeEach(() => {
  sdkFetch.mockReset()
  staff.role = "owner"
  window.localStorage.clear()
})

describe("AiCreditsLowBanner", () => {
  it("tells the owner the credits are low, with the line and a top-up", async () => {
    renderBanner(low())
    const banner = await screen.findByRole("status")
    expect(banner).toHaveTextContent("Yapay zekâ krediniz azaldı")
    expect(banner).toHaveTextContent("40 kredi kaldı (uyarı eşiği 50)")
    expect(screen.getByRole("button", { name: "Kredi yükle" })).toBeInTheDocument()
  })

  it("tells none left as an alert", async () => {
    renderBanner(
      wallet({
        plan: { remaining: 0, renews_on: "2026-12-01" },
        alert: { level: "empty", threshold: 50 },
      })
    )
    expect(await screen.findByRole("alert")).toHaveTextContent("Yapay zekâ krediniz bitti")
  })

  it("draws nothing while the credits are fine, the warning is off or the credits are not on", async () => {
    for (const answer of [
      wallet({ alert: { level: "ok", threshold: 50 } }),
      wallet({ alert: null }),
      { available: false },
    ]) {
      sdkFetch.mockReset()
      const { container, unmount } = renderBanner(answer)
      await settled()
      expect(container).toBeEmptyDOMElement()
      unmount()
    }
  })

  it("stays hidden for that level of that period once hidden, and comes back at none", async () => {
    const first = renderBanner(low())
    await userEvent.click(await screen.findByRole("button", { name: "Uyarıyı gizle" }))
    expect(screen.queryByRole("status")).toBeNull()
    first.unmount()

    const again = renderBanner(low())
    await settled()
    expect(again.container).toBeEmptyDOMElement()
    again.unmount()

    renderBanner(
      wallet({
        plan: { remaining: 0, renews_on: "2026-12-01" },
        alert: { level: "empty", threshold: 50 },
      })
    )
    expect(await screen.findByRole("alert")).toBeInTheDocument()
  })

  it("draws nothing and asks nothing for a role other than owner and admin", async () => {
    for (const role of ["operations", "readonly"]) {
      staff.role = role
      const { container, unmount } = renderBanner(low())
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(container).toBeEmptyDOMElement()
      unmount()
    }
    expect(sdkFetch).not.toHaveBeenCalled()
  })

  it("shows the admin the warning without a top-up of their own", async () => {
    staff.role = "admin"
    renderBanner(low())
    expect(await screen.findByRole("status")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Kredi yükle" })).toBeNull()
  })
})
