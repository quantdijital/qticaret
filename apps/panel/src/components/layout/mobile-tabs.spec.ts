import { describe, expect, it } from "vitest"
import { moreGroups, tabFor } from "./mobile-tabs"
import type { NavItem } from "./navigation"

describe("the phone's tab for a path", () => {
  it.each([
    ["/", "overview"],
    // The bell's list belongs to Özet, whose bar holds the bell
    ["/notifications", "overview"],
    ["/orders", "orders"],
    ["/orders/order_01", "orders"],
    ["/payment-links", "orders"],
    ["/orders/review", "orders"],
    ["/products", "products"],
    ["/products/prod_01", "products"],
    ["/customers", "customers"],
    ["/customers/groups", "customers"],
    ["/customers/cus_01", "customers"],
  ])("puts %s under %s", (path, tab) => {
    expect(tabFor(path)).toBe(tab)
  })

  it.each(["/more", "/orders/returns", "/reports", "/settings/shipping", "/chat", "/nowhere"])(
    "puts %s under Daha fazla",
    (path) => {
      expect(tabFor(path)).toBe("more")
    }
  )
})

const keys = (allowed: (item: NavItem) => boolean) =>
  moreGroups(allowed).flatMap((group) => group.rows.map((row) => row.key))

describe("Daha fazla's list", () => {
  const all = keys(() => true)
  const titles = moreGroups(() => true).map((group) => group.title)

  it("holds no tab's own screen, but a tab's other pages under its name", () => {
    for (const tab of [
      "dashboard",
      "orders",
      "products",
      "customers",
      "orders.all",
      "customers.all",
    ]) {
      expect(all).not.toContain(tab)
    }
    expect(all).toEqual(expect.arrayContaining(["paymentLinks", "customers.groups"]))
    expect(titles).toEqual(expect.arrayContaining(["nav.orders", "nav.customers"]))
  })

  it("puts an item's pages under its name, so a report never reads as a screen of its own", () => {
    const reports = moreGroups(() => true).find((group) => group.title === "nav.reports")
    expect(reports?.rows.map((row) => row.key)).toEqual(
      expect.arrayContaining(["reports.summary", "reports.products"])
    )
    const first = moreGroups(() => true)[0]
    expect(first?.rows.map((row) => row.key)).not.toContain("reports.products")
  })

  it("holds the rest of the menu, İade talepleri and settings among them, each once", () => {
    expect(all).toEqual(expect.arrayContaining(["orders.returns", "categories", "settings"]))
    expect(new Set(all).size).toBe(all.length)
  })

  it("leaves out what the role may not open, and a group left empty", () => {
    const allowed = (item: NavItem) => item.needs !== "marketing" && item.feature === undefined
    const groups = moreGroups(allowed)
    expect(groups.flatMap((group) => group.rows).every(allowed)).toBe(true)
    expect(groups.every((group) => group.rows.length > 0)).toBe(true)
  })

  it("hides an item's pages from a role that may not open the item", () => {
    const shown = keys((item) => item.key !== "promotions")
    expect(shown).not.toContain("promotions.all")
    expect(shown).not.toContain("promotions.priceLists")
  })
})
