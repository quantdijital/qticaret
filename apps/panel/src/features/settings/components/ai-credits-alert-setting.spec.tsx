import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import i18next from "i18next"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { aiCreditsAlert } from "@/features/ai/credits-alert"
import { AiCreditsAlertSetting } from "./ai-credits-alert-setting"
import { wallet } from "./ai-credits.fixtures"

const sdkFetch = vi.hoisted(() => vi.fn())
const staff = vi.hoisted(() => ({ role: "owner" }))

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: sdkFetch } } }))
vi.mock("@/features/auth/api/staff", () => ({ useStaff: () => staff }))

interface Settings {
  low_alert: boolean
  low_threshold: number | null
}

function renderSetting(settings: Settings, credits: unknown = wallet({ alert: null })) {
  let stored = settings
  sdkFetch.mockImplementation(
    (url: string, init?: { method?: string; body?: Partial<Settings> }) => {
      if (url === "/admin/ai/credits") {
        return Promise.resolve(credits)
      }
      if (init?.method === "POST") {
        stored = { ...stored, ...init.body }
      }
      return Promise.resolve({ values: stored })
    }
  )
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <AiCreditsAlertSetting />
    </QueryClientProvider>
  )
}

const saves = (): unknown[][] =>
  (sdkFetch.mock.calls as [string, { method?: string; body?: unknown } | undefined][])
    .filter(([, init]) => init?.method === "POST")
    .map(([url, init]) => [url, init?.body])

beforeEach(() => {
  sdkFetch.mockReset()
  staff.role = "owner"
})

describe("AiCreditsAlertSetting", () => {
  it("turns the warning off with its switch, the line's field going with it", async () => {
    renderSetting(
      { low_alert: true, low_threshold: null },
      wallet({ alert: { level: "ok", threshold: 50 } })
    )
    const toggle = await screen.findByRole("switch", { name: "Kredi azalınca haber ver" })
    expect(toggle).toBeChecked()
    expect(screen.getByPlaceholderText("Otomatik (50)")).toBeInTheDocument()
    await userEvent.click(toggle)
    await waitFor(() => {
      expect(saves()).toEqual([["/admin/platform-settings/ai_credits", { low_alert: false }]])
    })
    await waitFor(() => {
      expect(screen.queryByText("Uyarı eşiği")).toBeNull()
    })
  })

  it("saves the owner's own line", async () => {
    renderSetting({ low_alert: true, low_threshold: null })
    const field = await screen.findByLabelText(/Uyarı eşiği/)
    await userEvent.type(field, "120")
    await userEvent.click(screen.getByRole("button", { name: "Kaydet" }))
    await waitFor(() => {
      expect(saves()).toEqual([["/admin/platform-settings/ai_credits", { low_threshold: 120 }]])
    })
  })

  it("is not drawn without the platform's credits or for another role", async () => {
    const { container, unmount } = renderSetting(
      { low_alert: true, low_threshold: null },
      { available: false }
    )
    await waitFor(() => {
      expect(sdkFetch).toHaveBeenCalledWith("/admin/ai/credits")
    })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(container).toBeEmptyDOMElement()
    unmount()
    sdkFetch.mockReset()
    staff.role = "operations"
    const other = renderSetting({ low_alert: true, low_threshold: null })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(other.container).toBeEmptyDOMElement()
    expect(sdkFetch).not.toHaveBeenCalled()
  })
})

describe("aiCreditsAlert: the bell's words", () => {
  const t = i18next.t.bind(i18next)

  it("says the credits left and the line, or none left, and opens the AI settings", () => {
    const low = aiCreditsAlert(t, { kind: "ai_credits", level: "low", left: 1200, threshold: 2000 })
    expect(low?.title).toBe("Yapay zekâ krediniz azaldı")
    expect(low?.description).toBe("1.200 kredi kaldı (uyarı eşiği 2.000).")
    expect(low?.link.to).toBe("/extensions/$id")
    const empty = aiCreditsAlert(t, { kind: "ai_credits", level: "empty", left: 0, threshold: 50 })
    expect(empty?.title).toBe("Yapay zekâ krediniz bitti")
    expect(aiCreditsAlert(t, { kind: "orders" })).toBeNull()
  })
})
