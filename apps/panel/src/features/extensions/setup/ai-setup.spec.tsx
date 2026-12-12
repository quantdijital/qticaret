import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { AiServicesAnswer } from "@/features/ai/api/ai"
import { AiSetup } from "./ai-setup"
import type { AiSetupId } from "./ai-setup"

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

function serve(ownKeys: boolean, { keyConfigured = true } = {}) {
  fetchMock.mockImplementation((url: string) => {
    if (url === "/admin/ai/services") {
      return Promise.resolve(services(ownKeys))
    }
    if (url === "/admin/features") {
      return Promise.resolve({
        features: [{ key: "ai.reviews", default: false, owner: "tenant", enabled: false }],
      })
    }
    if (url.startsWith("/admin/ai/usage")) {
      // The credits' use and report: `ai-parts.spec.tsx` reads them
      return new Promise(() => undefined)
    }
    return Promise.resolve({ key_configured: keyConfigured, accounts: [] })
  })
}

function renderSetup(id: AiSetupId) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <AiSetup id={id} />
    </QueryClientProvider>
  )
}

/** The AI entries' Kurulum: the cards Ayarlar > Yapay zekâ held until 2026-12-12. */
describe("AiSetup", () => {
  beforeEach(() => {
    fetchMock.mockReset()
  })

  it("a row for each service, each with its own data note behind the (i)", async () => {
    serve(true)
    renderSetup("ai_own_keys")
    const table = await screen.findByRole("table", { name: "Servisler" })
    expect(within(table).getByRole("columnheader", { name: "Servis" })).toBeInTheDocument()
    for (const name of ["DeepSeek", "MiniMax", "Gemini"]) {
      expect(within(table).getByRole("row", { name: new RegExp(name) })).toBeInTheDocument()
    }
    const note = (name: string) =>
      screen.getByRole("button", { name: `Bilgi: ${name} verisi nereye gider` })
    expect(note("DeepSeek")).toHaveAccessibleDescription(/Veri Çin'de işlenir/)
    expect(note("Gemini")).toHaveAccessibleDescription(/ücretli kullanımda kullanmaz/)
    expect(note("MiniMax")).toHaveAccessibleDescription(/belirtilmemiş/)
    for (const name of ["DeepSeek", "MiniMax", "Gemini"]) {
      expect(note(name)).toHaveAccessibleDescription(/Kişisel veri gönderilmez/)
    }
    // Only the connected one has a menu; the others are a Bağla each
    expect(screen.getByRole("button", { name: "DeepSeek işlemleri" })).toBeInTheDocument()
    expect(screen.getAllByRole("button", { name: "Bağla" })).toHaveLength(2)
    expect(screen.queryByText(/Kendi anahtarınızla kullanım/)).toBeNull()
  })

  it("keeps the platform's credits on their own page, out of the key table", async () => {
    serve(true)
    const base = fetchMock.getMockImplementation()
    fetchMock.mockImplementation((url: string) => {
      if (url === "/admin/ai/services") {
        const answer = services(true)
        answer.services.push({
          id: "platform",
          capabilities: ["text"],
          status: "connected",
          funding: "platform_credit",
          data_note_key: "ai.data_note.platform",
        })
        return Promise.resolve(answer)
      }
      if (url === "/admin/ai/credits") {
        return Promise.resolve({
          available: true,
          plan: { remaining: 40, renews_on: "2026-12-01" },
          purchased: { remaining: 0, expires_on: null },
          daily: { cap: 300, remaining: 300 },
          tasks: { seo_title: 1 },
          packs: [],
          pending_order: null,
        })
      }
      return (base as (url: string) => Promise<unknown>)(url)
    })
    renderSetup("ai_credits")
    expect(await screen.findByRole("heading", { name: "Platform kredisi" })).toBeInTheDocument()
    cleanup()
    renderSetup("ai_own_keys")
    const table = await screen.findByRole("table", { name: "Servisler" })
    expect(within(table).queryByRole("row", { name: /Platform kredisi/ })).toBeNull()
  })

  it("the reviews switch is a line, its words behind the (i)", async () => {
    serve(true)
    renderSetup("ai_reviews")
    const toggle = await screen.findByRole("switch", { name: "Yorum ve sorularda yapay zekâ" })
    expect(toggle).toHaveAccessibleDescription(/yanıt taslağı hazırlar.*Yazarın adı/)
    expect(
      screen.getByRole("button", { name: "Bilgi: Yorum ve sorularda yapay zekâ" })
    ).toBeInTheDocument()
    // Kept for a screen reader and the search, not shown
    expect(screen.getByText(/Taslak siz göndermeden yayımlanmaz/)).toHaveClass("sr-only")
  })

  it("own keys not granted, a key stored from before: the table to remove it, one line", async () => {
    serve(false)
    renderSetup("ai_own_keys")
    expect(
      await screen.findByText(/Kendi anahtarınızla kullanım mağazanıza açık değil/)
    ).toBeInTheDocument()
    for (const connect of screen.getAllByRole("button", { name: "Bağla" })) {
      expect(connect).toBeDisabled()
    }
  })

  it("says once, above the table, when the server cannot keep a key", async () => {
    serve(true, { keyConfigured: false })
    renderSetup("ai_own_keys")
    expect(await screen.findByText(/şifreleme anahtarı tanımlı değil/)).toBeInTheDocument()
    await waitFor(() => {
      for (const connect of screen.getAllByRole("button", { name: "Bağla" })) {
        expect(connect).toBeDisabled()
      }
    })
    expect(screen.getAllByText(/şifreleme anahtarı tanımlı değil/)).toHaveLength(1)
  })
})
