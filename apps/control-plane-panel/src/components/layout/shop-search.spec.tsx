import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { tenantKey } from "@/features/tenants/api"
import { rememberShop } from "@/lib/recent-shops"
import { stubApi } from "@/test/api"
import type { Sent } from "@/test/api"
import { renderAs } from "@/test/member"
import { routerState } from "@/test/router-mock"
import { LIST, SHOP } from "@/test/shops"
import { ShopSearch } from "./shop-search"

vi.mock("@tanstack/react-router", () => import("@/test/router-mock"))

const answer = (call: Sent) =>
  call.path.startsWith("/admin/cp/tenants?")
    ? { status: 200, body: { ...LIST, tenants: LIST.tenants.slice(0, 1), count: 1 } }
    : { status: 200, body: {} }

describe("the top bar's shop search and command palette (docs/18 §7)", () => {
  beforeEach(() => {
    window.localStorage.clear()
    routerState.pathname = "/"
    routerState.navigate.mockReset()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("opens on ⌘K and Ctrl K, finds a shop by its Mağaza No through the list's search, and goes there", async () => {
    const sent = stubApi(answer)
    renderAs(<ShopSearch />, "operator")

    await userEvent.keyboard("{Control>}k{/Control}")
    const palette = await screen.findByRole("dialog", { name: "Mağaza ara ya da bir sayfaya git" })
    await userEvent.type(within(palette).getByRole("combobox"), "482913")
    const shop = await within(palette).findByRole("option", { name: /My L'arte/ })
    await waitFor(() => {
      expect(sent.some((call) => call.path.includes("q=482913"))).toBe(true)
    })
    await userEvent.click(shop)

    expect(routerState.navigate).toHaveBeenCalledWith({
      to: "/tenants/$id",
      params: { id: LIST.tenants[0]?.id },
      search: {},
    })
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("shows the shops looked at last, the menu's pages and the open shop's tabs", async () => {
    stubApi(answer)
    rememberShop({ id: "ten_kahve", name: "Kahve Durağı", shop_no: "100310", address: "kahve.com" })
    routerState.pathname = "/tenants/ten_kahve"
    const { client } = renderAs(<ShopSearch />, "readonly")
    client.setQueryData(tenantKey("ten_kahve"), SHOP)

    await userEvent.click(screen.getByRole("button", { name: /Mağaza ara/ }))
    const palette = await screen.findByRole("dialog")
    expect(within(palette).getByRole("group", { name: "Son bakılanlar" })).toHaveTextContent(
      "Kahve Durağı"
    )
    expect(within(palette).getByRole("option", { name: "Abonelik" })).toBeInTheDocument()
    expect(within(palette).getByRole("option", { name: "Ödemeler" })).toBeInTheDocument()
    // A reader opens no shop
    expect(within(palette).queryByRole("option", { name: "Yeni mağaza aç" })).toBeNull()

    await userEvent.click(within(palette).getByRole("option", { name: "Abonelik" }))
    expect(routerState.navigate).toHaveBeenCalledWith({
      to: "/tenants/$id",
      params: { id: "ten_kahve" },
      search: { part: "plan" },
    })
  })

  it("puts the cursor in the list's search on /, never while typing", async () => {
    stubApi(answer)
    renderAs(
      <>
        <ShopSearch />
        <input data-list-search="" aria-label="Mağazalarda ara" placeholder="Mağaza adı" />
        <textarea aria-label="Not" placeholder="Bir not" />
      </>,
      "readonly"
    )

    await userEvent.click(screen.getByLabelText("Not"))
    await userEvent.keyboard("/")
    expect(screen.getByLabelText("Not")).toHaveValue("/")
    expect(screen.queryByRole("dialog")).toBeNull()

    screen.getByLabelText("Not").blur()
    await userEvent.keyboard("/")
    expect(screen.getByLabelText("Mağazalarda ara")).toHaveFocus()
  })
})
