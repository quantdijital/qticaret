import { act, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { PhoneBackContext } from "../hooks/use-phone-back"
import { MobileTopBar } from "./mobile-top-bar"
import { PageHeader } from "./page-header"

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children, ...rest }: { to: string; children: ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}))

/** The observers the header made, to say its title went under the bar or came back. */
const observers: { callback: IntersectionObserverCallback }[] = []

function scrollTitle(under: boolean) {
  act(() => {
    for (const { callback } of observers) {
      callback(
        [
          {
            isIntersecting: !under,
            boundingClientRect: { top: under ? -40 : 80 },
            rootBounds: { top: 44 },
          } as unknown as IntersectionObserverEntry,
        ],
        {} as IntersectionObserver
      )
    }
  })
}

function bar(): HTMLElement {
  const el = document.querySelector<HTMLElement>("[data-slot=mobile-top-bar]")
  if (!el) {
    throw new Error("no top bar")
  }
  return el
}

beforeEach(() => {
  observers.length = 0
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
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: IntersectionObserverCallback) {
        observers.push({ callback })
      }
      observe = () => undefined
      disconnect = () => undefined
    }
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
})

function Phone({ children }: { children: ReactNode }) {
  return (
    <>
      <MobileTopBar />
      <main>{children}</main>
    </>
  )
}

describe("PageHeader on a phone", () => {
  it("shows a root's large title in the page and the same title small in the bar once it has scrolled under it", () => {
    render(
      <Phone>
        <PageHeader title="Siparişler" description="Gelen siparişler" meta="3 kargo bekliyor" />
      </Phone>
    )
    const page = screen.getByRole("main")
    // One heading: the bar's copy is hidden from screen readers
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1)
    expect(within(page).getByRole("heading", { level: 1, name: "Siparişler" })).toBeVisible()
    expect(page).toHaveTextContent("3 kargo bekliyor")
    // The description is prose: left out on a phone
    expect(page).not.toHaveTextContent("Gelen siparişler")
    expect(bar()).not.toHaveAttribute("data-collapsed")

    scrollTitle(true)
    expect(bar()).toHaveAttribute("data-collapsed", "true")
    expect(bar()).toHaveTextContent("Siparişler")

    scrollTitle(false)
    expect(bar()).not.toHaveAttribute("data-collapsed")
  })

  it("puts a pushed screen's back link and title in the bar, its data line in the page", () => {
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
    expect(top).toHaveAttribute("data-collapsed", "true")
    expect(within(top).getByRole("heading", { level: 1, name: "#1047" })).toBeVisible()
    expect(within(top).getByRole("link", { name: "Siparişler" })).toHaveAttribute("href", "/orders")
    expect(screen.getByRole("main")).toHaveTextContent("Bugün 11:02 · Mehmet Kaya")
  })

  it("goes back to its section list when a layout gives one and the page names none (Ayarlar)", () => {
    render(
      <Phone>
        <PhoneBackContext.Provider value={{ to: "/settings", label: "Ayarlar" }}>
          <PageHeader title="Kargo ve teslimat" />
        </PhoneBackContext.Provider>
      </Phone>
    )
    const top = bar()
    expect(within(top).getByRole("link", { name: "Ayarlar" })).toHaveAttribute("href", "/settings")
    expect(within(top).getByRole("heading", { level: 1, name: "Kargo ve teslimat" })).toBeVisible()
  })

  it("says Geri for a long screen name, to leave the title room", () => {
    render(
      <Phone>
        <PageHeader title="Kupa" back={{ to: "/attributes", label: "Özellik şablonları" }} />
      </Phone>
    )
    const back = within(bar()).getByRole("link", { name: "Özellik şablonları" })
    expect(back).not.toHaveTextContent("Özellik şablonları")
  })

  it("keeps two actions in the bar and puts more behind …", async () => {
    render(
      <Phone>
        <PageHeader
          title="Ürünler"
          action={
            <>
              <button type="button">Ekle</button>
              <button type="button">Dışa aktar</button>
              <button type="button">İçe aktar</button>
            </>
          }
        />
      </Phone>
    )
    const top = within(bar())
    expect(top.getByRole("button", { name: "Ekle" })).toBeInTheDocument()
    expect(top.queryByRole("button", { name: "Dışa aktar" })).toBeNull()
    await userEvent.click(top.getByRole("button", { name: /headerMenu\.more|Diğer işlemler/ }))
    const sheet = screen.getByRole("dialog")
    expect(within(sheet).getByRole("button", { name: "Dışa aktar" })).toBeInTheDocument()
    expect(within(sheet).getByRole("button", { name: "İçe aktar" })).toBeInTheDocument()
  })

  it("draws itself as on a wide screen when no bar is mounted", () => {
    render(<PageHeader title="Siparişler" description="Gelen siparişler" />)
    expect(screen.getByText("Gelen siparişler")).toBeInTheDocument()
  })
})
