import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, renderHook, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { AiServicesAnswer, AiUsageAnswer } from "@/features/ai/api/ai"
import { useAlertText } from "@/features/notifications/alert-text"
import { formatEstimate } from "@/features/ai/format"
import { AiPage } from "./ai-page"

const fetchMock = vi.hoisted(() => vi.fn())
const staff = vi.hoisted(() => ({ role: "owner" }))

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("@/features/auth/api/staff", () => ({
  useCan: () => true,
  useStaff: () => staff,
}))
vi.mock("@tanstack/react-router", () => ({
  // The page's first tab (the services) opens; the writing guidance is the second
  useSearch: () => ({}),
  useNavigate: () => vi.fn(),
  Link: ({ children }: { children: React.ReactNode }) => <a href="/">{children}</a>,
}))

const services = (ownKeys: boolean): AiServicesAnswer => ({
  services: ["deepseek", "minimax", "gemini"].map((id) => ({
    id,
    capabilities: ["text"],
    status: id === "deepseek" ? "connected" : "not_connected",
    funding: "own_key",
    data_note_key: `ai.data_note.${id}`,
  })),
  tasks: [],
  flags: { own_keys: ownKeys },
})

const usage: AiUsageAnswer = {
  month: "2026-11",
  services: [
    {
      id: "deepseek",
      count: 12,
      succeeded: 10,
      refused: 1,
      failed: 1,
      estimated_cost_micros: { USD: 4_200 },
    },
  ],
  tasks: [
    { id: "test_text", count: 12, succeeded: 10, refused: 1, failed: 1, estimated_cost_micros: {} },
  ],
  monthly: { used: 12, limit: 100 },
  daily: {
    text: { used: 3, limit: 500 },
    image: { used: 0, limit: 100 },
    video: { used: 0, limit: 10 },
  },
}

const unused: AiUsageAnswer = {
  ...usage,
  services: [],
  tasks: [],
  monthly: { used: 0, limit: 100 },
}

function serve(ownKeys: boolean, { used = true, keyConfigured = true } = {}) {
  fetchMock.mockImplementation((url: string) => {
    if (url === "/admin/ai/services") {
      return Promise.resolve(services(ownKeys))
    }
    if (url === "/admin/ai/usage") {
      return Promise.resolve(used ? usage : unused)
    }
    if (url === "/admin/features") {
      return Promise.resolve({
        features: [{ key: "ai.reviews", default: false, owner: "tenant", enabled: false }],
      })
    }
    return Promise.resolve({ key_configured: keyConfigured, accounts: [] })
  })
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <AiPage />
    </QueryClientProvider>
  )
}

describe("AiPage", () => {
  beforeEach(() => {
    fetchMock.mockReset()
  })

  it("the month's use: a small table, the ceilings beside the title, the notes behind (i)", async () => {
    serve(true)
    renderPage()
    expect(await screen.findByText("Deneme metni")).toBeInTheDocument()
    expect(screen.getByRole("rowheader", { name: "DeepSeek" })).toBeInTheDocument()
    expect(screen.getByText("12 / 100")).toBeInTheDocument()
    expect(screen.getByText("3 / 500")).toBeInTheDocument()
    // By service and by task
    expect(screen.getAllByText("2 tanesi sonuç vermedi")).toHaveLength(2)
    expect(screen.getByRole("button", { name: "Bilgi: Bu ayki kullanım" })).toBeInTheDocument()
    expect(screen.queryByText(/Maliyet, servislerin liste fiyatlarından/)).toBeNull()
  })

  it("the month's use, none yet: one line", async () => {
    serve(true, { used: false })
    renderPage()
    expect(await screen.findByText("Bu ay yapay zekâ henüz kullanılmadı.")).toBeInTheDocument()
    expect(screen.queryByRole("columnheader", { name: "Tahmini maliyet" })).toBeNull()
    expect(screen.getByText("0 / 100")).toBeInTheDocument()
  })

  it.each([
    ["spent", { calls: 7, credits: 1_250 }, "Bu ay platform kredisinden 1.250 kredi harcandı."],
    ["none spent", { calls: 0, credits: 0 }, null],
    ["a server without the field", undefined, null],
  ])("the platform's credits under the table: %s", async (_, credits, line) => {
    serve(true)
    const base = fetchMock.getMockImplementation() as (url: string) => Promise<unknown>
    fetchMock.mockImplementation((url: string) =>
      url === "/admin/ai/usage"
        ? Promise.resolve({ ...usage, platform_credits: credits })
        : base(url)
    )
    renderPage()
    expect(await screen.findByText("Deneme metni")).toBeInTheDocument()
    if (line) {
      expect(screen.getByText(line)).toBeInTheDocument()
    } else {
      expect(screen.queryByText(/platform kredisinden/)).toBeNull()
    }
  })

  it("own keys not granted, none stored: no key table; no credits either: says so once", async () => {
    serve(false)
    const base = fetchMock.getMockImplementation() as (url: string) => Promise<unknown>
    fetchMock.mockImplementation((url: string) => {
      if (url === "/admin/ai/services") {
        const answer = services(false)
        answer.services = answer.services.map((service) => ({
          ...service,
          status: "not_connected",
        }))
        return Promise.resolve(answer)
      }
      return base(url)
    })
    renderPage()
    expect(await screen.findByText(/platform kredisi mağazanıza açık değil/)).toBeInTheDocument()
    expect(screen.queryByRole("table", { name: "Servisler" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Bağla" })).toBeNull()
  })

  it("shows the usage tab, staff named, to the owner and admin only", async () => {
    serve(true)
    const owner = renderPage()
    expect(await screen.findByRole("tab", { name: "Kullanım" })).toBeInTheDocument()
    owner.unmount()
    staff.role = "operations"
    try {
      renderPage()
      await screen.findByRole("tab", { name: "Servisler" })
      expect(screen.queryByRole("tab", { name: "Kullanım" })).toBeNull()
    } finally {
      staff.role = "owner"
    }
  })
})

describe("formatEstimate", () => {
  it("shows a small estimate to its first figures and none as a dash", () => {
    expect(formatEstimate({ USD: 4_200 })).toMatch(/0,0042/)
    expect(formatEstimate({ USD: 1_250_000 })).toMatch(/1,25/)
    expect(formatEstimate({})).toBe("—")
  })
})

describe("the bell's account alert", () => {
  it("names an AI service in words and leads to its own keys' Kurulum", () => {
    const { result } = renderHook(() =>
      useAlertText({ kind: "provider_account", provider: "deepseek", changes: ["connected"] })
    )
    expect(result.current.title).toBe("DeepSeek hesap bilgileri değişti")
    expect(result.current.link).toMatchObject({
      to: "/extensions/$id",
      params: { id: "ai_own_keys" },
    })
  })
})
