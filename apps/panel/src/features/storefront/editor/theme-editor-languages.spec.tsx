import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { AdminLayoutTexts } from "@/features/storefront/api/layout-texts"
import { layoutOf, opened, renderEditor, serve } from "./theme-editor.fixtures"
import type { AdminMock, Init } from "./theme-editor.fixtures"

const fetchMock = vi.hoisted(() => vi.fn<(url: string, init?: Init) => Promise<unknown>>())
const admin = vi.hoisted<AdminMock>(() => ({
  productCategory: { list: vi.fn() },
  product: { list: vi.fn() },
  productCollection: { list: vi.fn() },
}))

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock }, admin } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
  useRouter: () => ({ history: { back: vi.fn() } }),
  useCanGoBack: () => true,
  useNavigate: () => vi.fn(),
  useBlocker: () => ({ status: "idle" }),
}))

// The design's texts in English as the server answers them: the top strip's line
const TEXTS: AdminLayoutTexts = {
  locale: "en",
  translation_status: "approved",
  published_at: null,
  draft: {},
  published: {},
  parts: [
    {
      key: "duyurular",
      group: "header",
      page_id: null,
      type: "announcement_bar",
      slots: [{ key: "lines.0", kind: "text", required: true, source: "Kargo bedava" }],
    },
  ],
}

describe("ThemeEditor in another language (adr/0089 Ek C5)", () => {
  beforeEach(() => {
    fetchMock.mockReset()
  })

  it("offers no language switch while no other storefront language is on", async () => {
    serve(fetchMock, admin, layoutOf())
    renderEditor()
    await opened()
    expect(screen.queryByRole("radiogroup", { name: "Düzenlenen dil" })).not.toBeInTheDocument()
  })

  it("edits only the texts in English, the Turkish beside each, the sections' tree away", async () => {
    const user = userEvent.setup()
    serve(fetchMock, admin, layoutOf(), { locales: ["en"], texts: TEXTS })
    renderEditor()
    await opened()

    const languages = await screen.findByRole("radiogroup", { name: "Düzenlenen dil" })
    await user.click(within(languages).getByRole("radio", { name: "İngilizce" }))

    const pane = await screen.findByRole("region", { name: "İngilizce metinler" })
    expect(screen.queryByRole("navigation", { name: "Sayfanın bölümleri" })).not.toBeInTheDocument()
    expect(within(pane).getAllByText("1 eksik").length).toBeGreaterThan(0)
    const field = within(pane).getByRole("textbox", { name: "Kargo bedava için çeviri" })
    expect(field).toHaveAttribute("placeholder", "Kargo bedava")

    await user.type(field, "Free shipping")
    expect(within(pane).getAllByText("Tamam").length).toBeGreaterThan(0)
    // "Vazgeç" puts the saved words back
    await user.click(within(pane).getByRole("button", { name: "Vazgeç" }))
    expect(field).toHaveValue("")

    await user.type(field, "Free shipping")
    await user.click(within(pane).getByRole("button", { name: "Kaydet" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/storefront-layout/texts?locale=en", {
        method: "POST",
        body: { texts: { duyurular: { "lines.0": "Free shipping" } } },
      })
    })

    // Back in Turkish: the sections' tree again
    await user.click(within(languages).getByRole("radio", { name: "Türkçe" }))
    expect(await opened()).toBeInTheDocument()
  })

  it("shows the preview in the language edited, redrawn after each save of its words", async () => {
    const user = userEvent.setup()
    serve(fetchMock, admin, layoutOf(), { locales: ["en"], texts: TEXTS })
    renderEditor()
    await opened()
    const preview = await screen.findByTitle("Vitrin önizlemesi")
    await waitFor(() => {
      expect(preview).toHaveAttribute("src", expect.stringMatching(/\/onizleme\/sfl_\d+$/))
    })

    const languages = await screen.findByRole("radiogroup", { name: "Düzenlenen dil" })
    await user.click(within(languages).getByRole("radio", { name: "İngilizce" }))
    // The storefront under its English prefix draws the draft with the English words
    await waitFor(() => {
      expect(screen.getByTitle("Vitrin önizlemesi")).toHaveAttribute(
        "src",
        expect.stringMatching(/\/en\/preview\/sfl_\d+$/)
      )
    })
    const before = screen.getByTitle("Vitrin önizlemesi").getAttribute("src")

    const pane = await screen.findByRole("region", { name: "İngilizce metinler" })
    await user.type(
      within(pane).getByRole("textbox", { name: "Kargo bedava için çeviri" }),
      "Free shipping"
    )
    await user.click(within(pane).getByRole("button", { name: "Kaydet" }))
    // A save of the words is a new draft to show: a fresh link, still in English
    await waitFor(() => {
      const src = screen.getByTitle("Vitrin önizlemesi").getAttribute("src")
      expect(src).not.toBe(before)
      expect(src).toMatch(/\/en\/preview\/sfl_\d+$/)
    })

    // Back in Turkish: the Turkish address again
    await user.click(within(languages).getByRole("radio", { name: "Türkçe" }))
    await waitFor(() => {
      expect(screen.getByTitle("Vitrin önizlemesi")).toHaveAttribute(
        "src",
        expect.stringMatching(/\/onizleme\/sfl_\d+$/)
      )
    })
  })
})
