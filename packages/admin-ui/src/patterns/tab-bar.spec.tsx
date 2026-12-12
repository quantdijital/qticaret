import { fireEvent, render, screen } from "@testing-library/react"
import { House, ShoppingBag } from "lucide-react"
import { describe, expect, it, vi } from "vitest"
import { ActionBar } from "./action-bar"
import { TabBar } from "./tab-bar"

const items = [
  { key: "overview", href: "/", label: "Özet", icon: House },
  {
    key: "orders",
    href: "/orders?stage=to_ship",
    label: "Siparişler",
    icon: ShoppingBag,
    badge: 120,
  },
]

describe("the phone's tab bar", () => {
  it("marks the current tab and caps a count at 99+", () => {
    render(<TabBar items={items} current="orders" />)
    // Named by its label alone, the count its description
    const orders = screen.getByRole("link", { name: "Siparişler" })
    expect(orders).toHaveAccessibleDescription("99+")
    expect(orders).toHaveAttribute("aria-current", "page")
    expect(orders).toHaveTextContent("99+")
    expect(orders).toHaveAttribute("href", "/orders?stage=to_ship")
    expect(screen.getByRole("link", { name: "Özet" })).not.toHaveAttribute("aria-current")
  })

  it("hands a tap to the app, and leaves the page's foot room only while it stands", () => {
    const onSelect = vi.fn()
    const { rerender, unmount } = render(
      <TabBar items={items} current="overview" onSelect={onSelect} />
    )
    fireEvent.click(screen.getByRole("link", { name: /Siparişler/ }))
    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({ key: "orders" }),
      expect.anything()
    )
    expect(document.documentElement).toHaveAttribute("data-tab-bar")

    rerender(<TabBar items={items} current="overview" hidden />)
    expect(screen.queryByRole("navigation")).toBeNull()
    expect(document.documentElement).not.toHaveAttribute("data-tab-bar")
    unmount()
  })
})

describe("the action bar", () => {
  it("stands at the screen's foot, marked on the root while it does", () => {
    const { unmount } = render(
      <ActionBar data-testid="bar">
        <button type="button">Kargoya ver</button>
      </ActionBar>
    )
    expect(screen.getByTestId("bar").parentElement).toBe(document.body)
    expect(document.documentElement).toHaveAttribute("data-action-bar")
    unmount()
    expect(document.documentElement).not.toHaveAttribute("data-action-bar")
  })
})
