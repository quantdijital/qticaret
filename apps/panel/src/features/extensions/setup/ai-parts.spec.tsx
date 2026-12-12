import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { AiServicesAnswer, AiUsageAnswer } from "@/features/ai/api/ai"
import { AiAssistantSetup, AiCreditsSetup, AiWritingSetup } from "./ai-parts"

const fetchMock = vi.hoisted(() => vi.fn())
const staff = vi.hoisted(() => ({ role: "owner" }))

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("@/features/auth/api/staff", () => ({
  useCan: () => true,
  useStaff: () => staff,
}))
vi.mock("@tanstack/react-router", () => ({
  useSearch: () => ({}),
  useNavigate: () => vi.fn(),
  Link: ({ children }: { children: React.ReactNode }) => <a href="/">{children}</a>,
}))

const PLATFORM: AiServicesAnswer["services"][number] = {
  id: "platform",
  capabilities: ["text"],
  status: "connected",
  funding: "platform_credit",
  data_note_key: "ai.data_note.platform",
}

const services = (ownKeys: boolean, platform = false): AiServicesAnswer => ({
  services: [
    {
      id: "deepseek",
      capabilities: ["text"],
      status: "not_connected",
      funding: "own_key",
      data_note_key: "ai.data_note.deepseek",
    },
    ...(platform ? [PLATFORM] : []),
  ],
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

const credits = {
  available: true,
  plan: { remaining: 40, renews_on: "2026-12-01" },
  purchased: { remaining: 0, expires_on: null },
  daily: { cap: 300, remaining: 300 },
  tasks: { seo_title: 1 },
  packs: [],
  pending_order: null,
}

function serve({ ownKeys = true, platform = false, used = usage } = {}) {
  fetchMock.mockImplementation((url: string) => {
    switch (url) {
      case "/admin/ai/services":
        return Promise.resolve(services(ownKeys, platform))
      case "/admin/ai/usage":
        return Promise.resolve(used)
      case "/admin/ai/credits":
        return Promise.resolve(credits)
      default:
        // Whatever else a card asks: it is not what these tests look at
        return new Promise(() => undefined)
    }
  })
}

function renderPart(part: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}>{part}</QueryClientProvider>)
}

/** The AI entries' Ayarlar with what Ayarlar > Yapay zekâ held until 2026-12-12. */
describe("the AI entries' parts", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    staff.role = "owner"
  })

  it("credits: the month's use, a small table, the ceilings beside the title", async () => {
    serve()
    renderPart(<AiCreditsSetup />)
    expect(await screen.findByText("Deneme metni")).toBeInTheDocument()
    expect(screen.getByRole("rowheader", { name: "DeepSeek" })).toBeInTheDocument()
    expect(screen.getByText("12 / 100")).toBeInTheDocument()
    expect(screen.getByText("3 / 500")).toBeInTheDocument()
    expect(screen.getAllByText("2 tanesi sonuç vermedi")).toHaveLength(2)
    expect(screen.getByRole("heading", { name: "Platform kredisi" })).toBeInTheDocument()
  })

  it("credits: the month's use, none yet, is one line", async () => {
    serve({ used: { ...usage, services: [], tasks: [], monthly: { used: 0, limit: 100 } } })
    renderPart(<AiCreditsSetup />)
    expect(await screen.findByText("Bu ay yapay zekâ henüz kullanılmadı.")).toBeInTheDocument()
    expect(screen.getByText("0 / 100")).toBeInTheDocument()
  })

  it("assistant: the shop's notes under the switch", async () => {
    serve()
    renderPart(<AiAssistantSetup />)
    expect(await screen.findByText("Mağaza notları")).toBeInTheDocument()
  })

  it("writing: neither credits nor a key is said once, on top", async () => {
    serve({ ownKeys: false })
    renderPart(<AiWritingSetup />)
    expect(await screen.findByText(/platform kredisi mağazanıza açık değil/)).toBeInTheDocument()
  })

  it("writing: with credits, no such line", async () => {
    serve({ ownKeys: false, platform: true })
    renderPart(<AiWritingSetup />)
    await vi.waitFor(() => {
      expect(fetchMock.mock.calls.some(([url]) => url === "/admin/ai/services")).toBe(true)
    })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(screen.queryByText(/platform kredisi mağazanıza açık değil/)).toBeNull()
  })
})
