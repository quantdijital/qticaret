import { describe, expect, it } from "vitest"
import {
  ALL_NAV_ITEMS,
  FOOTER_ITEMS,
  MENU_ITEMS,
  NAV_GROUPS,
  childFor,
  itemFor,
  navItem,
} from "./navigation"

describe("itemFor: the menu item a page lights", () => {
  it.each(["/customers", "/customers/groups", "/customers/abandoned-carts", "/customers/cus_1"])(
    "lights Müşteriler on %s",
    (path) => {
      expect(itemFor(path)?.key).toBe("customers")
    }
  )

  it.each([
    "/wholesale",
    "/wholesale/tiers",
    "/wholesale/tiers/wst_1",
    "/wholesale/orders",
    "/wholesale/wacc_1",
  ])("lights Toptancılar, not Müşteriler, on %s (the owner, 2026-11-16)", (path) => {
    expect(itemFor(path)?.key).toBe("wholesale")
  })

  it("lights Eklentiler on its page, Ayarlar on a settings page", () => {
    expect(itemFor("/extensions")?.key).toBe("extensions")
    expect(itemFor("/extensions/paytr")?.key).toBe("extensions")
    expect(itemFor("/settings/seo")?.key).toBe("settings")
    expect(itemFor("/shipping")?.key).toBe("shipping")
    expect(itemFor("/attributes/addon-templates/t1")?.key).toBe("attributes")
  })

  it("lights none on the alerts page, which belongs to the top bar's bell", () => {
    expect(itemFor("/notifications")).toBeUndefined()
  })
})

describe("the menu's foot", () => {
  it("puts Eklentiler above Ayarlar, for a role that may change settings", () => {
    expect(FOOTER_ITEMS.map((item) => [item.key, item.to, item.needs])).toEqual([
      ["extensions", "/extensions", "settings"],
      ["settings", "/settings", undefined],
    ])
    expect(MENU_ITEMS.slice(-2)).toEqual(FOOTER_ITEMS)
  })
})

describe("the menu's groups (the owner, 2026-12-11)", () => {
  it("puts each item under a short group: sales first, then catalog, marketing, storefront", () => {
    expect(NAV_GROUPS.map((group) => [group.key, group.items.map((item) => item.key)])).toEqual([
      [null, ["dashboard", "reports", "chat"]],
      ["sales", ["orders", "orders.returns", "customers", "wholesale", "shipping", "taxes"]],
      ["catalog", ["products", "attributes", "categories", "brands", "collections", "inventory"]],
      // SEO is Settings > SEO now, its one home
      ["marketing", ["promotions", "bulkMessages", "popups", "reviews"]],
      ["storefront", ["themeEditor", "looks", "menus", "pages", "content", "media"]],
    ])
  })

  it("gives every line and every page under one an icon of its own kind", () => {
    for (const item of MENU_ITEMS) {
      expect(item.icon, item.key).toBeTruthy()
      for (const page of item.children ?? []) {
        expect(page.icon, page.key).toBeTruthy()
      }
    }
  })

  it("opens each item's pages with its own list first", () => {
    for (const item of MENU_ITEMS.filter((each) => each.children)) {
      expect(item.children?.[0]?.to, item.key).toBe(item.to)
    }
    expect(navItem("orders").children?.map((page) => page.to)).toEqual([
      "/orders",
      "/payment-links",
      "/orders/review",
      "/orders/chargebacks",
      "/orders/invoices",
    ])
    expect(navItem("customers").children?.map((page) => page.to)).toEqual([
      "/customers",
      "/customers/groups",
      "/customers/abandoned-carts",
      "/customers/contact-messages",
      "/customers/travelers",
      "/customers/marketplace-buyers",
    ])
  })

  it("keeps every page a section's own tabs reach (no route lost)", () => {
    const paths = new Set(
      MENU_ITEMS.flatMap((item) => [item.to, ...(item.children ?? []).map((page) => page.to)])
    )
    for (const path of [
      "/payment-links",
      "/orders/returns",
      "/wholesale/tiers",
      "/wholesale/orders",
      "/promotions/price-lists",
      "/promotions/gift-cards",
      "/reviews/questions",
      "/reports/customers",
      "/reports/search",
    ]) {
      expect(paths.has(path), path).toBe(true)
    }
  })

  it("keeps every route and gate where it was", () => {
    expect(navItem("reports")).toMatchObject({ to: "/reports" })
    expect(navItem("reviews")).toMatchObject({ to: "/reviews" })
    expect(navItem("media")).toMatchObject({ to: "/media" })
    expect(navItem("bulkMessages")).toMatchObject({
      to: "/bulk-messages",
      feature: "marketing.campaigns",
      needs: "bulkMessages",
    })
    expect(navItem("paymentLinks")).toMatchObject({
      feature: "orders.payment_links",
      needs: "paymentLinks",
    })
  })
})

describe("SEO (the owner, 2026-11-23: its one home is Settings > SEO)", () => {
  it("is no item of the menu; its pages light Ayarlar", () => {
    expect(() => navItem("seo")).toThrow()
    expect(itemFor("/settings/seo")?.key).toBe("settings")
  })
})

describe("the Sayfalar item (adr/0073 Ek not 2026-11-20)", () => {
  it("stands in Vitrin before the blog, lit on its list", () => {
    expect(navItem("pages")).toMatchObject({ to: "/storefront/pages" })
    expect(itemFor("/storefront/pages")?.key).toBe("pages")
    expect(itemFor("/content")?.key).toBe("content")
    const storefront = NAV_GROUPS.find((group) => group.key === "storefront")
    const keys = storefront?.items.map((item) => item.key) ?? []
    expect(keys.indexOf("pages")).toBeLessThan(keys.indexOf("content"))
  })
})

describe("the lit line and page", () => {
  it("lights Siparişler on a page under it, and that page", () => {
    expect(itemFor("/payment-links/new")?.key).toBe("orders")
    expect(childFor(navItem("orders"), "/payment-links/new")?.key).toBe("paymentLinks")
    expect(childFor(navItem("orders"), "/orders/ord_1")?.key).toBe("orders.all")
    expect(childFor(navItem("orders"), "/orders/review")?.key).toBe("orders.review")
  })

  it("lights İade talepleri, not Siparişler, on the returns", () => {
    expect(itemFor("/orders/returns")?.key).toBe("orders.returns")
  })

  it("lights a report's own line under Raporlar", () => {
    expect(itemFor("/reports/finance")?.key).toBe("reports")
    expect(childFor(navItem("reports"), "/reports/finance")?.key).toBe("reports.finance")
    expect(childFor(navItem("reports"), "/reports")?.key).toBe("reports.summary")
  })

  it("lists the map's screens among its lines, its own lists left out", () => {
    const keys = ALL_NAV_ITEMS.map((item) => item.key)
    expect(keys).toContain("paymentLinks")
    expect(keys).toContain("reports.finance")
    expect(keys).not.toContain("orders.all")
  })
})

describe("the Toptancılar item", () => {
  it("sits behind the wholesale flag and the wholesale capability (ADR-0068 §9)", () => {
    expect(navItem("wholesale")).toMatchObject({
      to: "/wholesale",
      feature: "customers.wholesale",
      needs: "wholesale",
    })
  })
})
