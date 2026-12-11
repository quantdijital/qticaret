import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { ShopEntryPage } from "./shop-entry-page"

const search: { value: { code?: string } } = vi.hoisted(() => ({ value: {} }))

vi.mock("@tanstack/react-router", () => ({
  useSearch: () => search.value,
}))

const LABEL = "Mağaza kodu"
const SUBMIT = { name: "Devam et" }

describe("ShopEntryPage (adr/0091 addendum 2026-12-02)", () => {
  beforeEach(() => {
    search.value = {}
    window.localStorage.clear()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("asks the shop code and goes to the shop's panel", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response(JSON.stringify({ url: "http://localhost:10201/" }))))
    )
    const go = vi.fn()
    render(<ShopEntryPage go={go} />)

    expect(screen.queryByText(/Mağaza No/)).toBeNull()
    const field = screen.getByLabelText(LABEL)
    expect(field).toHaveAttribute("placeholder", "Örn. bicak-atolyesi")
    await userEvent.type(field, "Bicak Atolyesi")
    expect(field).toHaveValue("bicakatolyesi")
    await userEvent.clear(field)
    await userEvent.type(field, "bicak-atolyesi")
    await userEvent.click(screen.getByRole("button", SUBMIT))

    await vi.waitFor(() => {
      expect(go).toHaveBeenCalledWith("http://localhost:10201/")
    })
    expect(window.localStorage.getItem("qt.shop-entry.code")).toBe("bicak-atolyesi")
  })

  it("links to the privacy notice", () => {
    render(<ShopEntryPage go={vi.fn()} />)

    expect(screen.getByRole("link", { name: "Gizlilik ve KVKK" })).toHaveAttribute(
      "href",
      "/gizlilik"
    )
  })

  it("fills the code a link sent, and says plainly when none opens", async () => {
    search.value = { code: "atolye" }
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response("{}", { status: 404 })))
    )
    const go = vi.fn()
    render(<ShopEntryPage go={go} />)

    expect(screen.getByLabelText(LABEL)).toHaveValue("atolye")
    await userEvent.click(screen.getByRole("button", SUBMIT))

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Bu kodla açık bir mağaza bulunamadı."
    )
    expect(go).not.toHaveBeenCalled()
  })

  it("refuses a malformed code and a platform name without asking", async () => {
    const fetcher = vi.fn()
    vi.stubGlobal("fetch", fetcher)
    const go = vi.fn()
    render(<ShopEntryPage go={go} />)

    await userEvent.type(screen.getByLabelText(LABEL), "482913")
    await userEvent.click(screen.getByRole("button", SUBMIT))
    expect(await screen.findByRole("alert")).toHaveTextContent("harfle başlar")

    await userEvent.clear(screen.getByLabelText(LABEL))
    await userEvent.type(screen.getByLabelText(LABEL), "atolye-vitrin")
    await userEvent.click(screen.getByRole("button", SUBMIT))
    expect(await screen.findByRole("alert")).toHaveTextContent("Bu bir mağaza kodu olamaz.")

    expect(fetcher).not.toHaveBeenCalled()
    expect(go).not.toHaveBeenCalled()
  })

  it("never stays pending when the way on fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response(JSON.stringify({ url: "http://localhost:10201/" }))))
    )
    const go = vi.fn(() => {
      throw new Error("navigation refused")
    })
    render(<ShopEntryPage go={go} />)

    await userEvent.type(screen.getByLabelText(LABEL), "atolye")
    await userEvent.click(screen.getByRole("button", SUBMIT))

    expect(await screen.findByRole("alert")).toHaveTextContent("Şu an bağlanılamıyor.")
    expect(screen.getByRole("button", SUBMIT)).toBeEnabled()
  })
})
