import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { SeoSettings } from "@/features/settings/api/sections"
import { languagePayloadOf as payloadOf } from "@/features/settings/storefront-languages"
import { StorefrontLanguagesCard } from "./storefront-languages-card"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

// As the backend's defaults: no language besides Turkish, x-default automatic, the band on
const SAVED: SeoSettings = {
  canonical_host: null,
  url_style: { product: "prefixed", category: "prefixed", brand: "prefixed" },
  title_templates: {
    product: "{ürün_adı} | {mağaza}",
    category: "{kategori} | {mağaza}",
    brand: "{marka} | {mağaza}",
    page: "{başlık} | {mağaza}",
    post: "{başlık} | {mağaza}",
    landing: "{başlık} | {mağaza}",
  },
  description_templates: { product: "{kısa_açıklama}" },
  robots_txt: "User-agent: *\nAllow: /",
  ai_crawler_preset: "ai_search_visible",
  default_og_image: null,
  home: { title: null, description: null },
  storefront_locales: [],
  hreflang_x_default: null,
  language_banner: true,
}

const renderCard = (saved: SeoSettings = SAVED) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <StorefrontLanguagesCard saved={saved} />
    </QueryClientProvider>
  )

describe("StorefrontLanguagesCard", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    fetchMock.mockImplementation((_url: string, init?: { body?: Partial<SeoSettings> }) =>
      Promise.resolve({ values: { ...SAVED, ...init?.body } })
    )
  })

  it("keeps Turkish on and English off by default, the band on", () => {
    renderCard()
    const turkish = screen.getByRole("switch", { name: "Türkçe (ana dil)" })
    expect(turkish).toBeChecked()
    expect(turkish).toBeDisabled()
    expect(screen.getByRole("switch", { name: "İngilizce vitrin (/en)" })).not.toBeChecked()
    expect(screen.getByRole("switch", { name: "Dil öneri bandı" })).toBeChecked()
    // Says the English pages stay out of search until translated
    expect(screen.getByText(/noindex/)).toBeInTheDocument()
  })

  it("saves English turned on with the band off, x-default left automatic", async () => {
    renderCard()
    await userEvent.click(screen.getByRole("switch", { name: "İngilizce vitrin (/en)" }))
    await userEvent.click(screen.getByRole("switch", { name: "Dil öneri bandı" }))
    await userEvent.click(screen.getByRole("button", { name: "Kaydet" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/platform-settings/seo", {
        method: "POST",
        body: { storefront_locales: ["en"], hreflang_x_default: null, language_banner: false },
      })
    })
  })
})

describe("payloadOf", () => {
  it("takes an x-default language that is on, Turkish always, one turned off back to automatic", () => {
    expect(payloadOf({ locales: { en: true }, xDefault: "en", banner: true })).toEqual({
      storefront_locales: ["en"],
      hreflang_x_default: "en",
      language_banner: true,
    })
    expect(payloadOf({ locales: { en: false }, xDefault: "tr", banner: true })).toMatchObject({
      storefront_locales: [],
      hreflang_x_default: "tr",
    })
    expect(payloadOf({ locales: { en: false }, xDefault: "en", banner: true })).toMatchObject({
      hreflang_x_default: null,
    })
    expect(payloadOf({ locales: { en: true }, xDefault: "auto", banner: true })).toMatchObject({
      hreflang_x_default: null,
    })
  })
})
