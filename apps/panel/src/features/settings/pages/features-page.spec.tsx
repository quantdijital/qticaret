import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { FeatureState } from "@/features/settings/api/features"
import { FeaturesPage } from "./features-page"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))

const FLAGS: FeatureState[] = [
  { key: "catalog.non_physical", default: false, owner: "tenant", enabled: false },
  { key: "catalog.booking", default: false, owner: "tenant", enabled: true },
  {
    key: "catalog.product_videos",
    default: true,
    owner: "package",
    granted: true,
    enabled: true,
  },
  {
    key: "marketplaces.trendyol",
    default: false,
    owner: "package",
    granted: false,
    enabled: false,
  },
  { key: "sales.international_ready", default: false, owner: "platform", enabled: false },
  { key: "payments.cash_on_delivery", default: false, owner: "tenant", enabled: false },
  { key: "seo.publish_gate", default: false, owner: "tenant", enabled: false },
  { key: "ai.reviews", default: false, owner: "tenant", enabled: false },
]

function serve(features: FeatureState[] = FLAGS, role = "owner") {
  fetchMock.mockImplementation((url: string, init?: { method?: string }) =>
    Promise.resolve(
      url === "/admin/staff/me"
        ? { role, can: {} }
        : init?.method === "POST"
          ? { feature: features[0] }
          : { features }
    )
  )
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <FeaturesPage />
    </QueryClientProvider>
  )
}

function card(title: string): HTMLElement {
  const section = screen.getByRole("heading", { name: title }).closest("section")
  if (!section) {
    throw new Error(`no card ${title}`)
  }
  return section
}

describe("FeaturesPage", () => {
  beforeEach(() => {
    fetchMock.mockReset()
  })

  it("shows the flags in cards by area", async () => {
    serve()
    renderPage()
    await screen.findByRole("heading", { name: "Katalog ve ürün" })
    expect(
      within(card("Katalog ve ürün")).getByRole("switch", { name: "Tarihli ürünler" })
    ).toBeChecked()
    expect(
      within(card("Satış ve ödeme")).getByRole("switch", { name: "Kapıda ödeme" })
    ).toBeInTheDocument()
    expect(within(card("Arama motorları (SEO)")).getAllByRole("switch")).toHaveLength(1)
    expect(within(card("Yapay zekâ")).getAllByRole("switch")).toHaveLength(1)
    // No flag of these areas, no card
    expect(screen.queryByRole("heading", { name: "Yaş sınırlı ürünler" })).toBeNull()
  })

  it("a line per flag, the full words behind the (i)", async () => {
    serve()
    renderPage()
    const toggle = await screen.findByRole("switch", { name: "Kapıda ödeme" })
    expect(screen.getByText("Müşteri ödemeyi teslimatta kuryeye yapar.")).toBeVisible()
    expect(toggle).toHaveAccessibleDescription(/Ayarlar > Ödeme > Kapıda ödeme/)
    expect(screen.getByRole("button", { name: "Bilgi: Kapıda ödeme" })).toBeInTheDocument()
  })

  it("a platform flag stays visible, locked, with its reason", async () => {
    serve()
    renderPage()
    const ready = await screen.findByRole("switch", { name: "Yurt dışı satış izni" })
    expect(ready).toBeDisabled()
    const row = ready.closest("li") as HTMLElement
    expect(within(row).getByText("Platformda")).toBeInTheDocument()
    expect(within(row).getByText(/buradan değiştirilemez/)).toBeInTheDocument()
  })

  it("a package feature not in the package stays locked and says so (adr/0085 Ek 2026-12-06)", async () => {
    serve()
    renderPage()
    const trendyol = await screen.findByRole("switch", { name: "Trendyol pazaryeri" })
    expect(trendyol).toBeDisabled()
    const row = trendyol.closest("li") as HTMLElement
    expect(within(row).getByText("Paketinizde yok")).toBeInTheDocument()
    expect(within(row).getByText(/paketinizi yükseltin/)).toBeInTheDocument()
  })

  it("a granted package feature is the shop's to switch off", async () => {
    serve()
    renderPage()
    const videos = await screen.findByRole("switch", { name: "Ürün videoları" })
    expect(videos).toBeEnabled()
    expect(within(videos.closest("li") as HTMLElement).queryByText(/Paketinizde/)).toBeNull()
    fireEvent.click(videos)
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/features/catalog.product_videos", {
        method: "POST",
        body: { enabled: false },
      })
    })
  })

  it("warns when a flag needs one that is off", async () => {
    serve()
    renderPage()
    const booking = await screen.findByRole("switch", { name: "Tarihli ürünler" })
    expect(
      within(booking.closest("li") as HTMLElement).getByText(
        /“Dijital ve hizmet ürünleri” özelliğinin de açık/
      )
    ).toBeInTheDocument()
  })

  it("a search narrows every card", async () => {
    serve()
    renderPage()
    await screen.findByRole("switch", { name: "Kapıda ödeme" })
    fireEvent.change(screen.getByRole("searchbox", { name: "Özellik ara" }), {
      target: { value: "KAPIDA" },
    })
    await waitFor(() => {
      expect(screen.queryByRole("heading", { name: "Katalog ve ürün" })).toBeNull()
    })
    expect(screen.getAllByRole("switch")).toHaveLength(1)
    expect(screen.getByRole("switch", { name: "Kapıda ödeme" })).toBeInTheDocument()

    fireEvent.change(screen.getByRole("searchbox", { name: "Özellik ara" }), {
      target: { value: "bulunmayan" },
    })
    expect(await screen.findByText("Aramanızla eşleşen özellik yok.")).toBeInTheDocument()
  })

  it("a switch sets the flag through the same route", async () => {
    serve()
    renderPage()
    fireEvent.click(await screen.findByRole("switch", { name: "Kapıda ödeme" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/features/payments.cash_on_delivery", {
        method: "POST",
        body: { enabled: true },
      })
    })
  })

  it("search in the shopper's words asks first before it goes on (adr/0077 §7)", async () => {
    serve([
      ...FLAGS,
      { key: "ai.storefront_search", default: false, owner: "tenant", enabled: false },
    ])
    renderPage()
    const search = await screen.findByRole("switch", { name: "Kendi cümlesiyle arama" })
    // The owner's alone: open once the signed-in owner is known
    await waitFor(() => {
      expect(search).toBeEnabled()
    })
    fireEvent.click(search)
    const dialog = await screen.findByRole("alertdialog")
    expect(within(dialog).getByText(/ad ve adres her zaman ayıklanamaz/)).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalledWith(
      "/admin/features/ai.storefront_search",
      expect.anything()
    )
    fireEvent.click(within(dialog).getByRole("button", { name: "Aç" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/features/ai.storefront_search", {
        method: "POST",
        body: { enabled: true },
      })
    })
  })

  it("the package's AI features are the owner's: anyone else sees them locked, with why", async () => {
    const ai: FeatureState[] = [
      ...FLAGS,
      { key: "ai.platform_credits", default: true, owner: "package", granted: true, enabled: true },
      { key: "ai.own_keys", default: false, owner: "package", granted: true, enabled: true },
    ]
    serve(ai, "admin")
    renderPage()
    const credits = await screen.findByRole("switch", { name: "Platform kredisi" })
    const videos = screen.getByRole("switch", { name: "Ürün videoları" })
    await waitFor(() => {
      expect(screen.getAllByText(/yalnız mağaza sahibi açıp kapatabilir/)).toHaveLength(3)
    })
    expect(credits).toBeDisabled()
    expect(
      within(credits.closest("li") as HTMLElement).getByText(/yalnız mağaza sahibi/)
    ).toBeInTheDocument()
    // A package feature that is not the owner's stays every admin's
    expect(videos).toBeEnabled()
  })

  it("the owner switches the package's AI features", async () => {
    serve([
      ...FLAGS,
      { key: "ai.platform_credits", default: true, owner: "package", granted: true, enabled: true },
    ])
    renderPage()
    const credits = await screen.findByRole("switch", { name: "Platform kredisi" })
    await waitFor(() => {
      expect(credits).toBeEnabled()
    })
    expect(screen.queryByText(/yalnız mağaza sahibi/)).toBeNull()
  })

  it("no flags: the empty note, no search", async () => {
    serve([])
    renderPage()
    expect(await screen.findByText(/Şu an açıp kapatılabilecek/)).toBeInTheDocument()
    expect(screen.queryByRole("searchbox")).toBeNull()
  })
})
