import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { toast } from "sonner"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { SummaryEmailCard } from "./summary-email-card"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const SECTION = "/admin/platform-settings/notifications"
const SAMPLE = "/admin/staff/me/summary-email/test"

const values = {
  staff_emails: ["sahip@magaza.example"],
  summary_mode: "off",
  summary_hour: 8,
  summary_weekday: 1,
  summary_skip_empty: true,
}

function answer(
  stored: Record<string, unknown>,
  sample: () => Promise<unknown> = () => Promise.resolve({ sent: true })
) {
  fetchMock.mockImplementation((url: string, init?: { method?: string }) => {
    if (url === SECTION && init?.method !== "POST") {
      return Promise.resolve({ section: "notifications", values: { ...values, ...stored } })
    }
    if (url === SECTION) {
      return Promise.resolve({ section: "notifications", values })
    }
    if (url === SAMPLE) {
      return sample()
    }
    return Promise.reject(new Error(`unexpected ${url}`))
  })
}

function renderCard() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <SummaryEmailCard />
    </QueryClientProvider>
  )
}

const postsTo = (url: string) =>
  fetchMock.mock.calls.filter(
    ([called, init]) =>
      called === url && (init as { method?: string } | undefined)?.method === "POST"
  )

describe("SummaryEmailCard", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.mocked(toast.success).mockReset()
    vi.mocked(toast.error).mockReset()
  })

  it("is off by default: no hour, day or quiet-day switch, nothing to save", async () => {
    answer({})
    renderCard()
    const mode = await screen.findByRole("combobox", { name: "Gönderim" })
    expect(mode).toHaveTextContent("Kapalı")
    expect(screen.queryByRole("combobox", { name: "Saat" })).toBeNull()
    expect(screen.queryByRole("combobox", { name: "Haftalık özet günü" })).toBeNull()
    expect(screen.queryByRole("switch", { name: "Boş günlerde gönderme" })).toBeNull()
    expect(screen.getByRole("button", { name: "Kaydet" })).toBeDisabled()
  })

  it("asks the hour but no day for a daily summary", async () => {
    answer({ summary_mode: "daily" })
    renderCard()
    expect(await screen.findByRole("combobox", { name: "Saat" })).toHaveTextContent("08:00")
    expect(screen.queryByRole("combobox", { name: "Haftalık özet günü" })).toBeNull()
    expect(screen.getByRole("switch", { name: "Boş günlerde gönderme" })).toBeChecked()
  })

  it.each(["weekly", "both"])("asks the day for %s", async (mode) => {
    answer({ summary_mode: mode, summary_weekday: 5 })
    renderCard()
    expect(await screen.findByRole("combobox", { name: "Haftalık özet günü" })).toHaveTextContent(
      "Cuma"
    )
  })

  it("turns it on and saves only what changed", async () => {
    const user = userEvent.setup()
    answer({})
    renderCard()
    await user.click(await screen.findByRole("combobox", { name: "Gönderim" }))
    await user.click(await screen.findByRole("option", { name: "Günlük ve haftalık" }))
    await user.click(screen.getByRole("combobox", { name: "Saat" }))
    await user.click(await screen.findByRole("option", { name: "07:00" }))
    await user.click(screen.getByRole("combobox", { name: "Haftalık özet günü" }))
    await user.click(await screen.findByRole("option", { name: "Pazar" }))
    await user.click(screen.getByRole("switch", { name: "Boş günlerde gönderme" }))
    await user.click(screen.getByRole("button", { name: "Kaydet" }))

    await waitFor(() => {
      expect(postsTo(SECTION)).toHaveLength(1)
    })
    expect(postsTo(SECTION)[0]?.[1]).toMatchObject({
      method: "POST",
      body: {
        summary_mode: "both",
        summary_hour: 7,
        summary_weekday: 7,
        summary_skip_empty: false,
      },
    })
    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith("Özet ayarları kaydedildi.")
    })
  })

  it("sends a sample to oneself, the kind the mode sends", async () => {
    const user = userEvent.setup()
    answer({ summary_mode: "weekly" })
    renderCard()
    await user.click(await screen.findByRole("button", { name: "Şimdi bir örnek gönder" }))
    await waitFor(() => {
      expect(postsTo(SAMPLE)[0]?.[1]).toMatchObject({ method: "POST", body: { kind: "weekly" } })
    })
    expect(toast.success).toHaveBeenCalledWith("Örnek özet e-posta adresinize gönderildi.")
  })

  it("holds the sample button while it sends", async () => {
    const user = userEvent.setup()
    let finish: (value: unknown) => void = () => undefined
    answer(
      {},
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    renderCard()
    const button = await screen.findByRole("button", { name: "Şimdi bir örnek gönder" })
    await user.click(button)
    await waitFor(() => {
      expect(button).toBeDisabled()
    })
    finish({ sent: true })
    await waitFor(() => {
      expect(button).toBeEnabled()
    })
  })

  it("says the server's word when samples are too many", async () => {
    const user = userEvent.setup()
    answer({}, () =>
      Promise.reject(
        Object.assign(new Error("limit"), {
          status: 429,
          message: "Çok fazla deneme. Lütfen biraz sonra tekrar deneyin.",
        })
      )
    )
    renderCard()
    await user.click(await screen.findByRole("button", { name: "Şimdi bir örnek gönder" }))
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "Çok fazla deneme. Lütfen biraz sonra tekrar deneyin."
      )
    })
  })
})
