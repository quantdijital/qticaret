import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { MenuTexts } from "@/features/storefront/api/menu-texts"
import { COMPANY, HELP, MAIN, editor, renderPage, serve } from "./menus-page.fixtures"
import type { AdminMock, Init } from "./menus-page.fixtures"

const fetchMock = vi.hoisted(() => vi.fn<(url: string, init?: Init) => Promise<unknown>>())
const admin = vi.hoisted<AdminMock>(() => ({
  productCategory: { list: vi.fn() },
  product: { list: vi.fn() },
  productCollection: { list: vi.fn() },
}))
const route = vi.hoisted(() => ({ search: {} as { menu?: string }, navigate: vi.fn() }))

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock }, admin } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  getRouteApi: () => ({ useSearch: () => route.search }),
  useNavigate: () => route.navigate,
  useBlocker: () => ({ status: "idle" }),
}))

// The header menu's words in English as the server answers them: none yet
const MAIN_TEXTS: MenuTexts = {
  id: MAIN.id,
  title: MAIN.title,
  location: "main",
  rank: 0,
  needs_title: false,
  translation: null,
  missing: 3,
  links: [
    {
      key: "category:pcat_kitchen",
      kind: "category",
      target: "pcat_kitchen",
      source_label: "Mutfak bıçakları",
      source_url: null,
      needs_label: true,
      needs_url: false,
      label: null,
      url: null,
      no_path: true,
      children: [
        {
          key: "product:prod_chef",
          kind: "product",
          target: "prod_chef",
          source_label: "Şef bıçağı",
          source_url: null,
          needs_label: true,
          needs_url: false,
          label: null,
          url: null,
          no_path: false,
          children: [],
        },
      ],
    },
    {
      key: "page:cnt_about",
      kind: "page",
      target: "cnt_about",
      source_label: "Biz kimiz",
      source_url: null,
      needs_label: true,
      needs_url: false,
      label: null,
      url: null,
      no_path: false,
      children: [],
    },
  ],
}

function serveLanguages(locales: string[]) {
  serve(fetchMock, admin, [MAIN, COMPANY, HELP])
  const base = fetchMock.getMockImplementation()
  fetchMock.mockImplementation((url: string, init?: Init) => {
    if (url === "/admin/platform-settings/seo") {
      return Promise.resolve({
        section: "seo",
        values: { storefront_locales: locales },
        version: 1,
      })
    }
    if (url === "/admin/storefront-menus?locale=en") {
      return Promise.resolve({ locale: "en", texts: [MAIN_TEXTS] })
    }
    if (url.endsWith("/texts?locale=en")) {
      return Promise.resolve({ locale: "en", texts: MAIN_TEXTS })
    }
    return base ? base(url, init) : Promise.reject(new Error(url))
  })
}

describe("MenusPage in another language (adr/0089 Ek C5)", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    route.search = {}
  })

  it("offers no language switch while no other storefront language is on", async () => {
    serveLanguages([])
    renderPage()
    await editor("Başlık menüsü")
    expect(screen.queryByRole("radiogroup", { name: "Düzenlenen dil" })).not.toBeInTheDocument()
  })

  it("edits the links' English names beside their Turkish, the links themselves Turkish only", async () => {
    const user = userEvent.setup()
    serveLanguages(["en"])
    renderPage()
    await editor("Başlık menüsü")

    const languages = await screen.findByRole("radiogroup", { name: "Düzenlenen dil" })
    await user.click(within(languages).getByRole("radio", { name: "İngilizce" }))

    const card = await editor("Başlık menüsü (İngilizce)")
    // No adding, no ordering in English
    expect(screen.queryByRole("button", { name: "Menü ekle" })).not.toBeInTheDocument()
    expect(within(card).getByText("3 eksik")).toBeInTheDocument()
    expect(
      within(card).getByText("Bu kaydın İngilizce adresi yok; İngilizce vitrinde görünmez.", {
        exact: false,
      })
    ).toBeInTheDocument()
    const kitchen = within(card).getByRole("textbox", {
      name: "Mutfak bıçakları için İngilizce ad",
    })
    expect(kitchen).toHaveAttribute("placeholder", "Mutfak bıçakları")

    await user.type(kitchen, "Kitchen knives")
    await user.type(
      within(card).getByRole("textbox", { name: "Şef bıçağı için İngilizce ad" }),
      "Chef's knife"
    )
    expect(within(card).getByText("1 eksik")).toBeInTheDocument()
    await user.click(within(card).getByRole("button", { name: "Kaydet" }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(`/admin/storefront-menus/${MAIN.id}/texts?locale=en`, {
        method: "POST",
        body: {
          title: null,
          links: {
            "category:pcat_kitchen": {
              label: "Kitchen knives",
              children: { "product:prod_chef": { label: "Chef's knife" } },
            },
          },
        },
      })
    })
  })

  it("puts the saved words back with Vazgeç", async () => {
    const user = userEvent.setup()
    serveLanguages(["en"])
    renderPage()
    await editor("Başlık menüsü")
    await user.click(
      within(await screen.findByRole("radiogroup", { name: "Düzenlenen dil" })).getByRole("radio", {
        name: "İngilizce",
      })
    )
    const card = await editor("Başlık menüsü (İngilizce)")
    const about = within(card).getByRole("textbox", { name: "Biz kimiz için İngilizce ad" })
    await user.type(about, "About us")
    await user.click(within(card).getByRole("button", { name: "Vazgeç" }))
    expect(about).toHaveValue("")
  })
})
