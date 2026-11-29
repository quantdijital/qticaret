import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { LanguageScope } from "./language-bar"
import { TranslationSection } from "./translation-section"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
// The rich editor needs a real browser; a textarea stands in for it
vi.mock("@/features/content/editor/rich-editor", () => ({
  RichEditor: ({ label }: { label: string }) => <textarea aria-label={label} />,
}))

const doc = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
})

interface Init {
  method?: string
  query?: Record<string, unknown>
  body?: Record<string, unknown>
}

/** The backend as the brand's English form reads it: no English yet, no English slug. */
function answer(url: string, init?: Init) {
  if (url === "/admin/translations/status") {
    return {
      statuses: [
        {
          id: "brand_1",
          required: 3,
          translated: 1,
          missing: ["description_doc", "slug"],
          has_path: false,
          complete: false,
        },
      ],
    }
  }
  if (url === "/admin/brands/brand_1") {
    return init?.method === "POST"
      ? { translation: init.body, translation_status: "approved" }
      : { translation: { name: null, description_doc: null }, translation_status: null }
  }
  if (url === "/admin/seo/brand/brand_1") {
    return { seo: { seo_title: null, seo_description: null } }
  }
  if (url === "/admin/seo/brand/brand_1/slugs") {
    return { slugs: { en: null } }
  }
  return {}
}

type Language = Parameters<typeof TranslationSection>[0]["language"]

const languageOf = (locales: readonly "en"[], locale: "en" | null): Language => ({
  locales,
  locale,
  setLocale: vi.fn(),
})

const wrap = (children: ReactNode) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {children}
    </QueryClientProvider>
  )

const section = (language: Language) => (
  <>
    <TranslationSection
      type="brand"
      id="brand_1"
      reference={{ name: "Kuzey Çeliği", description_doc: doc("Dövme çelik bıçaklar.") }}
      language={language}
    />
    <LanguageScope locked={language.locale !== null}>
      <label>
        Fiyat
        <input defaultValue="100" />
      </label>
    </LanguageScope>
  </>
)

describe("TranslationSection", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    fetchMock.mockImplementation((url: string, init?: Init) => Promise.resolve(answer(url, init)))
  })

  it("shows no language tab while the shop serves Turkish only", () => {
    wrap(section(languageOf([], null)))
    expect(screen.queryByRole("radiogroup", { name: "Düzenleme dili" })).not.toBeInTheDocument()
    expect(screen.queryByText("Türkçe")).not.toBeInTheDocument()
    expect(screen.getByLabelText("Fiyat")).toBeEnabled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("offers Türkçe | English with the English completeness badge", async () => {
    wrap(section(languageOf(["en"], null)))
    const tabs = screen.getByRole("radiogroup", { name: "Düzenleme dili" })
    expect(within(tabs).getByText("Türkçe")).toBeInTheDocument()
    expect(within(tabs).getByText("English")).toBeInTheDocument()
    expect(await screen.findByText("İngilizce: 1/3 alan")).toBeInTheDocument()
    // Turkish: the form as it is
    expect(screen.getByLabelText("Fiyat")).toBeEnabled()
  })

  it("in English keeps the structure read only and shows the Turkish beside each field", async () => {
    wrap(section(languageOf(["en"], "en")))
    expect(screen.getByLabelText("Fiyat")).toBeDisabled()
    const name = await screen.findByRole("textbox", { name: "Ad" })
    expect(name).toHaveValue("")
    expect(screen.getByText("Kuzey Çeliği")).toBeInTheDocument()
    expect(screen.getByText("Dövme çelik bıçaklar.")).toBeInTheDocument()
  })

  it("saves the English row with ?locale=en and the slug in English", async () => {
    const user = userEvent.setup()
    wrap(section(languageOf(["en"], "en")))
    await user.type(await screen.findByRole("textbox", { name: "Ad" }), "North Steel")
    await user.click(screen.getByRole("button", { name: "Başlıktan öner" }))
    expect(screen.getByRole("textbox", { name: "Adres (slug)" })).toHaveValue("north-steel")
    await user.click(screen.getByRole("button", { name: "Kaydet" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/brands/brand_1", {
        method: "POST",
        query: { locale: "en" },
        body: { name: "North Steel", translation_status: "approved" },
      })
    })
    expect(fetchMock).toHaveBeenCalledWith("/admin/seo/brand/brand_1/slugs/en", {
      method: "PUT",
      body: { slug: "north-steel" },
    })
    // The Turkish brand is never written
    expect(fetchMock).not.toHaveBeenCalledWith(
      "/admin/brands/brand_1",
      expect.not.objectContaining({ query: { locale: "en" } })
    )
  })

  it("keeps it a draft when 'Onaylı' is turned off", async () => {
    const user = userEvent.setup()
    wrap(section(languageOf(["en"], "en")))
    await user.type(await screen.findByRole("textbox", { name: "Ad" }), "North Steel")
    await user.click(screen.getByRole("switch", { name: "Onaylı (yayına hazır)" }))
    await user.click(screen.getByRole("button", { name: "Kaydet" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/admin/brands/brand_1",
        expect.objectContaining({ body: { name: "North Steel", translation_status: "draft" } })
      )
    })
  })
})
