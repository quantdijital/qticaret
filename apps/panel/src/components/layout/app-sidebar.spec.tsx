import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { Package } from "lucide-react"
import { createRef } from "react"
import type { ComponentProps } from "react"
import { describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { SidebarMenu, SidebarProvider, useSidebar } from "@qticaret/admin-ui/ui/sidebar"
import { NavLink } from "./app-sidebar"
import { NavParent } from "./nav-entry"
import { countBelow } from "./nav-below"
import { NavMorePill } from "./nav-more-pill"
import { navItem } from "./navigation"

const router = vi.hoisted(() => ({ pathname: "/" }))

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, search, ...rest }: ComponentProps<"a"> & { to: string; search?: true }) => (
    <a
      href={to}
      data-keeps-search={search === true ? "true" : undefined}
      {...rest}
      onClick={(event) => {
        // A test's DOM does not navigate; the menu's own handler runs
        event.preventDefault()
        rest.onClick?.(event)
      }}
    />
  ),
  useRouterState: ({
    select,
  }: { select?: (state: { location: { pathname: string } }) => unknown } = {}) =>
    select ? select({ location: { pathname: router.pathname } }) : router.pathname,
}))

/** The drawer's state, and a way to open it as the top bar's button does on a phone. */
function DrawerProbe() {
  const { openMobile, setOpenMobile } = useSidebar()
  return (
    <button
      type="button"
      onClick={() => {
        setOpenMobile(true)
      }}
    >
      {openMobile ? "drawer open" : "drawer closed"}
    </button>
  )
}

describe("the menu on a phone (a drawer)", () => {
  it("closes once an item is chosen, so the page it opens shows", async () => {
    render(
      <SidebarProvider>
        <DrawerProbe />
        <SidebarMenu>
          <NavLink
            item={{ key: "products", to: "/products", label: "nav.products", icon: Package }}
            active={false}
          />
        </SidebarMenu>
      </SidebarProvider>
    )

    await userEvent.click(screen.getByRole("button", { name: "drawer closed" }))
    expect(screen.getByRole("button", { name: "drawer open" })).toBeInTheDocument()
    await userEvent.click(screen.getByRole("link", { name: "Ürünler" }))

    expect(screen.getByRole("button", { name: "drawer closed" })).toBeInTheDocument()
  })
})

describe("Eklentiler at the menu's foot", () => {
  it("says how many extensions wait for the shop", () => {
    render(
      <SidebarProvider>
        <SidebarMenu>
          <NavLink item={navItem("extensions")} active={false} badge={2} />
        </SidebarMenu>
      </SidebarProvider>
    )
    const link = screen.getByRole("link", { name: "Eklentiler" })
    expect(link).toHaveAttribute("href", "/extensions")
    expect(link.closest("li")).toHaveTextContent("2")
  })
})

const orders = navItem("orders")
const pages = orders.children ?? []

/** Siparişler with its pages, the menu open or folded to icons. */
function Orders({ folded = false, open = false }: { folded?: boolean; open?: boolean }) {
  const onOpenChange = vi.fn()
  render(
    <SidebarProvider open={!folded}>
      <SidebarMenu>
        <NavParent
          item={orders}
          pages={pages}
          active
          activeChild="orders.all"
          open={open}
          onOpenChange={onOpenChange}
        />
      </SidebarMenu>
    </SidebarProvider>
  )
  return onOpenChange
}

describe("an item with pages, the menu open", () => {
  it("folds its pages out under it and back", async () => {
    const onOpenChange = Orders({ open: false })
    const button = screen.getByRole("button", { name: "Siparişler" })
    expect(button).toHaveAttribute("aria-expanded", "false")
    expect(screen.queryByRole("link", { name: "Ödeme bağlantıları" })).toBeNull()

    await userEvent.click(button)

    expect(onOpenChange).toHaveBeenCalledWith(true)
  })

  it("lists each page with its icon, the lit one marked", () => {
    Orders({ open: true })
    expect(screen.getByRole("button", { name: "Siparişler" })).toHaveAttribute(
      "aria-expanded",
      "true"
    )
    const all = screen.getByRole("link", { name: "Tüm siparişler" })
    expect(all).toHaveAttribute("href", "/orders")
    expect(all).toHaveAttribute("data-active", "true")
    expect(all.querySelector("svg")).not.toBeNull()
    expect(screen.getByRole("link", { name: "Ödeme bağlantıları" })).toHaveAttribute(
      "href",
      "/payment-links"
    )
  })
})

describe("an item with pages, the menu folded to icons (the owner, 2026-12-11)", () => {
  it("opens its own list from the icon, and its pages in a card while pointed at", async () => {
    Orders({ folded: true })
    const icon = screen.getByRole("link", { name: "Siparişler" })
    expect(icon).toHaveAttribute("href", "/orders")
    expect(icon).toHaveAttribute("aria-expanded", "false")

    await userEvent.hover(icon)

    expect(await screen.findByText("Siparişler", { selector: "p" })).toBeInTheDocument()
    expect(await screen.findByRole("link", { name: "Ödeme bağlantıları" })).toHaveAttribute(
      "href",
      "/payment-links"
    )
    expect(icon).toHaveAttribute("aria-expanded", "true")
    for (const page of ["Tüm siparişler", "İnceleme", "Ters ibrazlar", "Faturalar"]) {
      expect(screen.getByRole("link", { name: page })).toBeInTheDocument()
    }
  })

  it("is walked by keyboard: arrow right enters the card, arrow left goes back", async () => {
    Orders({ folded: true })
    const icon = screen.getByRole("link", { name: "Siparişler" })
    icon.focus()

    fireEvent.keyDown(icon, { key: "ArrowRight" })

    const first = await screen.findByRole("link", { name: "Tüm siparişler" })
    await waitFor(() => {
      expect(first).toHaveFocus()
    })
    fireEvent.keyDown(first, { key: "ArrowDown" })
    expect(screen.getByRole("link", { name: "Ödeme bağlantıları" })).toHaveFocus()
    fireEvent.keyDown(document.activeElement ?? first, { key: "ArrowLeft" })
    expect(icon).toHaveFocus()
    await waitFor(() => {
      expect(screen.queryByRole("link", { name: "Faturalar" })).toBeNull()
    })
  })
})

/** A box of lines, each placed where the test says (jsdom draws nothing). */
function linesIn(box: HTMLElement, bottoms: number[]) {
  box.getBoundingClientRect = () => ({ bottom: 300 }) as DOMRect
  for (const bottom of bottoms) {
    const line = document.createElement("a")
    line.dataset["sidebar"] = "menu-button"
    line.getBoundingClientRect = () => ({ bottom, height: 32 }) as DOMRect
    box.append(line)
  }
}

describe("the pill under the menu: no scrollbar, a count of what is below", () => {
  it("counts the lines past the box's bottom edge", () => {
    const box = document.createElement("div")
    linesIn(box, [100, 290, 300, 320, 640])
    expect(countBelow(box)).toBe(2)
  })

  it("says how many are below, scrolls down on a click, and is gone at the end", async () => {
    const box = document.createElement("div")
    document.body.append(box)
    linesIn(box, [100, 340, 380, 420])
    const scrollBy = vi.fn()
    box.scrollBy = scrollBy as typeof box.scrollBy
    const ref = createRef<HTMLDivElement>()
    ref.current = box
    render(<NavMorePill box={ref} />)

    const pill = await screen.findByRole("button", { name: /3 satır daha aşağıda/ })
    expect(pill).toHaveTextContent("3 aşağı")
    await userEvent.click(pill)
    expect(scrollBy).toHaveBeenCalledWith(expect.objectContaining({ behavior: "smooth" }))

    // Scrolled to the end: every line inside the box
    for (const line of box.querySelectorAll("a")) {
      line.getBoundingClientRect = () => ({ bottom: 200, height: 32 }) as DOMRect
    }
    fireEvent.scroll(box)
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /aşağıda/ })).toBeNull()
    })
    box.remove()
  })
})

describe("the reports under Raporlar keep the chosen period (as their tabs did)", () => {
  const reports = navItem("reports")
  const kinds = reports.children ?? []

  function renderReports({ at, folded = false }: { at: string; folded?: boolean }) {
    router.pathname = at
    render(
      <SidebarProvider open={!folded}>
        <SidebarMenu>
          <NavParent
            item={reports}
            pages={kinds}
            active={at.startsWith("/reports")}
            activeChild={undefined}
            open
            onOpenChange={vi.fn()}
          />
        </SidebarMenu>
      </SidebarProvider>
    )
  }

  it("carries the period from one report to another", () => {
    renderReports({ at: "/reports/finance" })
    expect(screen.getByRole("link", { name: "Stok" })).toHaveAttribute("data-keeps-search", "true")
    expect(screen.getByRole("link", { name: "Özet" })).toHaveAttribute("data-keeps-search", "true")
  })

  it("carries it from the folded menu's card too", async () => {
    renderReports({ at: "/reports", folded: true })
    await userEvent.hover(screen.getByRole("link", { name: "Raporlar" }))
    expect(await screen.findByRole("link", { name: "Finans" })).toHaveAttribute(
      "data-keeps-search",
      "true"
    )
  })

  it("carries nothing in from another section", () => {
    renderReports({ at: "/orders" })
    expect(screen.getByRole("link", { name: "Stok" })).not.toHaveAttribute("data-keeps-search")
  })

  it("is the reports' alone: an order's pages start afresh", () => {
    router.pathname = "/orders/review"
    Orders({ open: true })
    expect(screen.getByRole("link", { name: "Faturalar" })).not.toHaveAttribute("data-keeps-search")
    router.pathname = "/"
  })
})
