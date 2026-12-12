import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { PhoneBackContext } from "../hooks/use-phone-back"
import { useSelectableList } from "../hooks/use-select-mode"
import { MobileTopBar } from "./mobile-top-bar"
import { PageHeader } from "./page-header"
import { phoneLine } from "./page-header-line"

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children, ...rest }: { to: string; children: ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}))

function bar(): HTMLElement {
  const el = document.querySelector<HTMLElement>("[data-slot=mobile-top-bar]")
  if (!el) {
    throw new Error("no top bar")
  }
  return el
}

beforeEach(() => {
  vi.stubGlobal(
    "matchMedia",
    (query: string) =>
      ({
        matches: query.startsWith("(max-width"),
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }) as unknown as MediaQueryList
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
})

function Phone({ children }: { children: ReactNode }) {
  return (
    <>
      <MobileTopBar brand={<span>Mağaza logosu</span>} />
      <main>{children}</main>
    </>
  )
}

/** A list that can pick rows, as the orders list on a phone. */
function PickingList() {
  useSelectableList(true, () => undefined)
  return null
}

const MORE = /headerMenu\.more|Diğer işlemler/
const PICK = /^(list\.pick|Seç)$/
const DONE = /^(list\.pickDone|Bitti)$/

describe("PageHeader on a phone", () => {
  it("puts a tab's title in the bar beside the shop's mark, its live line under it, no prose", () => {
    render(
      <Phone>
        <PageHeader title="Siparişler" description="Gelen siparişler" meta="3 kargo bekliyor" />
      </Phone>
    )
    const top = bar()
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1)
    expect(within(top).getByRole("heading", { level: 1, name: "Siparişler" })).toBeVisible()
    expect(top).toHaveTextContent("Mağaza logosu")
    expect(top).not.toHaveAttribute("data-pushed", "true")
    expect(within(top).queryByRole("link")).toBeNull()
    const page = screen.getByRole("main")
    expect(page).toHaveTextContent("3 kargo bekliyor")
    expect(page).not.toHaveTextContent("Gelen siparişler")
  })

  it("puts a record's back chevron before the mark, its short description as its live line", () => {
    render(
      <Phone>
        <PageHeader
          title="#1047"
          description="Bugün 11:02 · Mehmet Kaya"
          back={{ to: "/orders", label: "Siparişler" }}
        />
      </Phone>
    )
    const top = bar()
    expect(top).toHaveAttribute("data-pushed", "true")
    expect(within(top).getByRole("heading", { level: 1, name: "#1047" })).toBeVisible()
    const back = within(top).getByRole("link", { name: "Siparişler" })
    expect(back).toHaveAttribute("href", "/orders")
    // The chevron alone: the name is its accessible name only
    expect(back).not.toHaveTextContent("Siparişler")
    expect(screen.getByRole("main")).toHaveTextContent("Bugün 11:02 · Mehmet Kaya")
  })

  it("goes back as its layout says when the page names none, without its prose", () => {
    render(
      <Phone>
        <PhoneBackContext.Provider value={{ to: "/settings", label: "Ayarlar" }}>
          <PageHeader title="Kargo ve teslimat" description="Kargo firmaları ve ücretler" />
        </PhoneBackContext.Provider>
      </Phone>
    )
    const top = bar()
    expect(within(top).getByRole("link", { name: "Ayarlar" })).toHaveAttribute("href", "/settings")
    expect(within(top).getByRole("heading", { level: 1, name: "Kargo ve teslimat" })).toBeVisible()
    expect(screen.getByRole("main")).not.toHaveTextContent("Kargo firmaları ve ücretler")
  })

  it("keeps the last two actions in the bar and puts the rest behind …", async () => {
    render(
      <Phone>
        <PageHeader
          title="Ürünler"
          action={
            <>
              <button type="button">Dışa aktar</button>
              <button type="button">İçe aktar</button>
              <button type="button">Ekle</button>
            </>
          }
        />
      </Phone>
    )
    const top = within(bar())
    expect(top.getByRole("button", { name: "İçe aktar" })).toBeInTheDocument()
    expect(top.getByRole("button", { name: "Ekle" })).toBeInTheDocument()
    expect(top.queryByRole("button", { name: "Dışa aktar" })).toBeNull()
    await userEvent.click(top.getByRole("button", { name: MORE }))
    const sheet = screen.getByRole("dialog")
    expect(within(sheet).getByRole("button", { name: "Dışa aktar" })).toBeInTheDocument()
  })

  it("offers a list's Seç behind … when there is one, and Bitti alone while picking", async () => {
    render(
      <Phone>
        <PickingList />
        <PageHeader
          title="Siparişler"
          action={
            <>
              <button type="button">Dışa aktar</button>
              <button type="button">Filtre</button>
              <button type="button">Ekle</button>
            </>
          }
        />
      </Phone>
    )
    const top = within(bar())
    expect(top.queryByRole("button", { name: PICK })).toBeNull()
    await userEvent.click(top.getByRole("button", { name: MORE }))
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: PICK }))
    expect(top.getByRole("button", { name: DONE })).toBeInTheDocument()
    expect(top.queryByRole("button", { name: "Ekle" })).toBeNull()
    await userEvent.click(top.getByRole("button", { name: DONE }))
    expect(top.getByRole("button", { name: "Ekle" })).toBeInTheDocument()
  })

  it("shows Seç as a word in the bar when nothing else needs …", () => {
    render(
      <Phone>
        <PickingList />
        <PageHeader title="Siparişler" />
      </Phone>
    )
    const top = within(bar())
    expect(top.getByRole("button", { name: PICK })).toBeInTheDocument()
    expect(top.queryByRole("button", { name: MORE })).toBeNull()
  })

  it("draws itself as on a wide screen when no bar is mounted", () => {
    render(<PageHeader title="Siparişler" description="Gelen siparişler" />)
    expect(screen.getByText("Gelen siparişler")).toBeInTheDocument()
  })
})

describe("a record's live line on a phone", () => {
  it("keeps its data and a short line, drops a sentence", () => {
    expect(phoneLine("3 sipariş", "Uzun açıklama.")).toBe("3 sipariş")
    expect(phoneLine(null, "Bugün 11:02 · Mehmet Kaya")).toBe("Bugün 11:02 · Mehmet Kaya")
    expect(phoneLine(null, "Ürününüzün adı, görselleri ve fiyatı.")).toBeNull()
    expect(phoneLine(null, "x".repeat(81))).toBeNull()
  })
})
