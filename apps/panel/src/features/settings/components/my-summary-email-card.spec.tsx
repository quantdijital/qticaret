import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { toast } from "sonner"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { MySummaryEmail } from "@/features/settings/api/summary-email"
import { MySummaryEmailCard } from "./my-summary-email-card"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const MINE = "/admin/staff/me/summary-email"

const mine = (over: {
  summary?: Partial<MySummaryEmail["summary"]>
  shop?: Partial<MySummaryEmail["shop"]>
}): MySummaryEmail => ({
  summary: { subscribed: false, chosen: null, locale: "tr", ...over.summary },
  shop: { mode: "daily", hour: 8, weekday: 1, ...over.shop },
})

function answer(stored: MySummaryEmail) {
  fetchMock.mockImplementation(
    (url: string, init?: { method?: string; body?: Partial<MySummaryEmail["summary"]> }) => {
      if (url === MINE && init?.method === "POST") {
        return Promise.resolve(mine({ summary: { ...stored.summary, ...init.body } }))
      }
      if (url === MINE) {
        return Promise.resolve(stored)
      }
      return Promise.resolve({ sent: true })
    }
  )
}

function renderCard() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <MySummaryEmailCard />
    </QueryClientProvider>
  )
}

describe("MySummaryEmailCard", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.mocked(toast.success).mockReset()
  })

  it("shows an owner's default on and when the shop sends it", async () => {
    answer(mine({ summary: { subscribed: true } }))
    renderCard()
    expect(await screen.findByRole("switch", { name: "Özeti bana gönder" })).toBeChecked()
    expect(screen.getByText("Günlük gönderiliyor, saat 08:00.")).toBeInTheDocument()
  })

  it("says the shop has it off", async () => {
    answer(mine({ shop: { mode: "off" } }))
    renderCard()
    expect(await screen.findByText(/Mağazada özet e-postası şu an kapalı/)).toBeInTheDocument()
  })

  it("turns one's own summary on, sending only that", async () => {
    const user = userEvent.setup()
    answer(mine({}))
    renderCard()
    const toggle = await screen.findByRole("switch", { name: "Özeti bana gönder" })
    expect(toggle).not.toBeChecked()
    await user.click(toggle)
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(MINE, { method: "POST", body: { subscribed: true } })
    })
    await waitFor(() => {
      expect(toggle).toBeChecked()
    })
    expect(toast.success).toHaveBeenCalledWith("Özet tercihiniz kaydedildi.")
  })

  it("changes the summary's language", async () => {
    const user = userEvent.setup()
    answer(mine({ summary: { subscribed: true } }))
    renderCard()
    const language = await screen.findByRole("combobox", { name: "Özetin dili" })
    expect(language).toHaveTextContent("Türkçe")
    await user.click(language)
    await user.click(await screen.findByRole("option", { name: "English" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(MINE, { method: "POST", body: { locale: "en" } })
    })
  })

  it("offers a sample of the shop's kind", async () => {
    const user = userEvent.setup()
    answer(mine({ shop: { mode: "weekly" } }))
    renderCard()
    await user.click(await screen.findByRole("button", { name: "Şimdi bir örnek gönder" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/staff/me/summary-email/test", {
        method: "POST",
        body: { kind: "weekly" },
      })
    })
  })
})
