import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { ShopEntryPage } from "./shop-entry-page"

const search: { value: { no?: string } } = vi.hoisted(() => ({ value: {} }))

vi.mock("@tanstack/react-router", () => ({
  useSearch: () => search.value,
}))

describe("ShopEntryPage (owner decision 2026-11-29)", () => {
  beforeEach(() => {
    search.value = {}
    window.localStorage.clear()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("asks one number with a numeric keyboard and goes to the shop's panel", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response(JSON.stringify({ url: "http://localhost:10201/" }))))
    )
    const go = vi.fn()
    render(<ShopEntryPage go={go} />)

    const field = screen.getByLabelText("Mağaza No")
    expect(field).toHaveAttribute("inputmode", "numeric")
    expect(field).toHaveAttribute("placeholder", "Örn. 482913")
    await userEvent.type(field, "48a2913")
    expect(field).toHaveValue("482913")
    await userEvent.click(screen.getByRole("button", { name: "Devam et" }))

    await vi.waitFor(() => {
      expect(go).toHaveBeenCalledWith("http://localhost:10201/")
    })
    expect(window.localStorage.getItem("qt.shop-entry.no")).toBe("482913")
  })

  it("fills the number the storefront's shortcut sent, and says plainly when none opens", async () => {
    search.value = { no: "731204" }
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response("{}", { status: 404 })))
    )
    const go = vi.fn()
    render(<ShopEntryPage go={go} />)

    expect(screen.getByLabelText("Mağaza No")).toHaveValue("731204")
    await userEvent.click(screen.getByRole("button", { name: "Devam et" }))

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Bu numarayla açık bir mağaza bulunamadı."
    )
    expect(go).not.toHaveBeenCalled()
  })

  it("refuses a malformed number without asking", async () => {
    const fetcher = vi.fn()
    vi.stubGlobal("fetch", fetcher)
    render(<ShopEntryPage go={vi.fn()} />)

    await userEvent.type(screen.getByLabelText("Mağaza No"), "0123")
    await userEvent.click(screen.getByRole("button", { name: "Devam et" }))

    expect(await screen.findByRole("alert")).toHaveTextContent("6 ya da 7 haneli")
    expect(fetcher).not.toHaveBeenCalled()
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

    await userEvent.type(screen.getByLabelText("Mağaza No"), "482913")
    await userEvent.click(screen.getByRole("button", { name: "Devam et" }))

    expect(await screen.findByRole("alert")).toHaveTextContent("Şu an bağlanılamıyor.")
    expect(screen.getByRole("button", { name: "Devam et" })).toBeEnabled()
  })
})
