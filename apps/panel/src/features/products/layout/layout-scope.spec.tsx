import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { PERSON, SETTINGS, drawn, renderPage } from "./page-layout.harness"
import { parsePersonal } from "./personal-layout"

const fetchMock = vi.hoisted(() => vi.fn<(url: string, init?: unknown) => Promise<unknown>>())
vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const KEY = `qt.panel.products.layout.v1:${PERSON}`
const SHOP_HIDES_FAQ = { main: [], side: [], hidden: ["faq"] }

const kept = () => {
  const raw = window.localStorage.getItem(KEY)
  return raw === null ? null : (JSON.parse(raw) as { hidden: string[] })
}
const keep = (hidden: string[]) => {
  window.localStorage.setItem(KEY, JSON.stringify({ main: [], side: [], hidden, open: [] }))
}
const shopSaves = () =>
  fetchMock.mock.calls.filter(
    ([url, init]) =>
      url === SETTINGS && (init as { method?: string } | undefined)?.method === "POST"
  )

async function openSheet(user: ReturnType<typeof userEvent.setup>) {
  // The person is known first: whom the layout is kept for, what they may do
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith("/admin/staff/me")
  })
  await user.click(screen.getByRole("button", { name: "arrange" }))
  return screen.getByRole("dialog", { name: "Ürün sayfasını düzenle" })
}

describe("whom the product page's layout is for", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    window.localStorage.clear()
    Element.prototype.scrollIntoView = vi.fn()
  })

  it("lets someone who may not change the settings save for themselves only", async () => {
    const user = userEvent.setup()
    renderPage(fetchMock, SHOP_HIDES_FAQ, { canShop: false })
    const sheet = await openSheet(user)
    expect(within(sheet).getByRole("radio", { name: "Yalnız benim için" })).toBeChecked()
    expect(within(sheet).getByRole("radio", { name: "Tüm mağaza için" })).toBeDisabled()
    expect(
      within(sheet).getByText("Mağazanın düzenini ayarları değiştirebilenler kaydeder.")
    ).toBeInTheDocument()

    await user.click(within(sheet).getByRole("switch", { name: "Arama motoru görünümü: göster" }))
    await user.click(within(sheet).getByRole("button", { name: "Kaydet" }))
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull()
    })
    expect(shopSaves()).toHaveLength(0)
    // A whole layout: the shop's hidden FAQ with the search appearance hidden too
    expect(kept()?.hidden).toEqual(["faq", "seo"])
    expect(drawn()).not.toContain("seo")
  })

  it("offers both to whoever may change the settings, the shop's chosen while they have none", async () => {
    const user = userEvent.setup()
    renderPage(fetchMock, SHOP_HIDES_FAQ)
    const sheet = await openSheet(user)
    expect(within(sheet).getByRole("radio", { name: "Tüm mağaza için" })).toBeChecked()
    expect(within(sheet).queryByText(/kendi düzeninizle/)).toBeNull()

    await user.click(within(sheet).getByRole("radio", { name: "Yalnız benim için" }))
    await user.click(within(sheet).getByRole("switch", { name: "Sık sorulan sorular: göster" }))
    await user.click(within(sheet).getByRole("button", { name: "Kaydet" }))
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull()
    })
    expect(shopSaves()).toHaveLength(0)
    expect(kept()?.hidden).toEqual([])
    expect(drawn()).toContain("faq")

    // Opened again: their own layout chosen and said so
    const again = await openSheet(user)
    expect(within(again).getByRole("radio", { name: "Yalnız benim için" })).toBeChecked()
    expect(
      within(again).getByText(
        "Bu sayfayı kendi düzeninizle görüyorsunuz; ekip mağazanın düzenini görür."
      )
    ).toBeInTheDocument()
  })

  it("draws the person's own layout over the shop's", async () => {
    keep(["seo"])
    renderPage(fetchMock, SHOP_HIDES_FAQ)
    expect(await screen.findByText("Gizli bölümler: Arama motoru görünümü")).toBeInTheDocument()
    expect(drawn()).toContain("faq")
    expect(drawn()).not.toContain("seo")
  })

  it("goes back to the shop's layout, dropping their own", async () => {
    const user = userEvent.setup()
    keep(["seo"])
    renderPage(fetchMock, SHOP_HIDES_FAQ, { canShop: false })
    const sheet = await openSheet(user)
    await user.click(within(sheet).getByRole("button", { name: "Mağaza düzenine dön" }))
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull()
    })
    expect(kept()).toBeNull()
    expect(await screen.findByText("Gizli bölümler: Sık sorulan sorular")).toBeInTheDocument()
    expect(drawn()).toContain("seo")
    expect(shopSaves()).toHaveLength(0)
  })

  it("saves for the whole shop, their own layout going so they see it", async () => {
    const user = userEvent.setup()
    keep(["seo"])
    renderPage(fetchMock, SHOP_HIDES_FAQ)
    const sheet = await openSheet(user)
    expect(within(sheet).getByRole("radio", { name: "Yalnız benim için" })).toBeChecked()
    await user.click(within(sheet).getByRole("radio", { name: "Tüm mağaza için" }))
    expect(
      within(sheet).getByText("Ekipteki herkesin sayfası değişir; kendi düzeniniz kalkar.")
    ).toBeInTheDocument()
    await user.click(within(sheet).getByRole("button", { name: "Kaydet" }))
    await waitFor(() => {
      expect(shopSaves()).toHaveLength(1)
    })
    expect(shopSaves()[0]?.[1]).toEqual({
      method: "POST",
      body: { product: expect.objectContaining({ hidden: ["seo"] }) as unknown },
    })
    await waitFor(() => {
      expect(kept()).toBeNull()
    })
    expect(drawn()).not.toContain("seo")
  })

  it("reads no layout of one's own from an unreadable value", () => {
    expect(parsePersonal("nonsense")).toBeNull()
    expect(parsePersonal({ main: [], side: [], hidden: ["seo"], open: [] })?.hidden).toEqual([
      "seo",
    ])
  })
})
