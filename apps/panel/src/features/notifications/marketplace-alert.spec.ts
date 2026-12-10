import { describe, expect, it } from "vitest"
import { i18next } from "@/lib/i18n"
import { marketplaceIssueAlert } from "./marketplace-alert"

const t = i18next.getFixedT("tr")

describe("a marketplace issue in the bell (standard §3)", () => {
  it("names the channel and the count, and opens the Issues tab on its kind", () => {
    const alert = marketplaceIssueAlert(t, {
      kind: "marketplace_issue",
      channel: "trendyol",
      trigger: "listing_rejected",
      count: 3,
    })
    expect(alert?.title).toBe("Trendyol 3 ilanı reddetti")
    expect(alert?.link).toEqual({
      to: "/settings/marketplaces/trendyol",
      search: { part: "issues", trigger: "listing_rejected" },
      params: {},
    })
  })

  it("leads to the channel's own page, and words an unknown kind plainly", () => {
    const alert = marketplaceIssueAlert(t, {
      kind: "marketplace_issue",
      channel: "n11",
      trigger: "something_new",
      count: 1,
    })
    expect(alert?.title).toBe("N11 sorunu")
    expect(alert?.link.to).toBe("/settings/marketplaces/n11")
  })

  it("is not about another alert nor an unknown channel", () => {
    expect(marketplaceIssueAlert(t, { kind: "low_stock" })).toBeNull()
    expect(
      marketplaceIssueAlert(t, { kind: "marketplace_issue", channel: "amazon", trigger: "x" })
    ).toBeNull()
  })

  it("opens a product import's run, its words its own", () => {
    const alert = marketplaceIssueAlert(t, {
      kind: "marketplace_issue",
      channel: "n11",
      trigger: "import_finished",
      count: 120,
      failed: 0,
      waiting: 4,
    })
    expect(alert?.title).toBe("N11: 120 ürün aktarıldı")
    expect(alert?.description).toBe("0 hatalı, 4 ürün kararınızı bekliyor.")
    expect(alert?.link).toEqual({
      to: "/settings/marketplaces/$channel/import",
      search: {},
      params: { channel: "n11" },
    })
  })

  it("words the finished import the server rings as its own kind, leading to the run", () => {
    const alert = marketplaceIssueAlert(t, {
      kind: "marketplace_import",
      channel: "trendyol",
      trigger: "import_finished",
      count: 24,
      failed: 0,
      waiting: 0,
      stock_waiting: 2,
    })
    expect(alert?.title).toBe("Trendyol: 24 ürün aktarıldı")
    expect(alert?.description).toBe(
      "0 hatalı, 0 ürün kararınızı bekliyor. 2 üründe stok farkı kararınızı bekliyor."
    )
    expect(alert?.link).toEqual({
      to: "/settings/marketplaces/$channel/import",
      search: {},
      params: { channel: "trendyol" },
    })
  })

  it("adds the listings that wait for a stock choice and stays amber", () => {
    const alert = marketplaceIssueAlert(t, {
      kind: "marketplace_issue",
      channel: "trendyol",
      trigger: "import_finished",
      count: 10,
      failed: 0,
      waiting: 0,
      stock_waiting: 3,
    })
    expect(alert?.description).toBe(
      "0 hatalı, 0 ürün kararınızı bekliyor. 3 üründe stok farkı kararınızı bekliyor."
    )
    expect(alert?.tone).toContain("warning")
  })
})
