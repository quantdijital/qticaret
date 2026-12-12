import { describe, expect, it } from "vitest"
import { trailFor } from "./trail"

describe("the top bar's trail", () => {
  it("names the group and the item on a list, the item last and no link", () => {
    expect(trailFor("/orders", "Siparişler")).toEqual([
      { label: "nav.groups.sales", group: true },
      { label: "nav.orders", to: undefined },
    ])
  })

  it("adds the page under the item, the item a link back", () => {
    expect(trailFor("/orders/review", "İnceleme")).toEqual([
      { label: "nav.groups.sales", group: true },
      { label: "nav.orders", to: "/orders" },
      expect.objectContaining({ label: expect.any(String) as string, to: undefined }),
    ])
  })

  it("ends a record's trail with the title its page gave", () => {
    expect(trailFor("/orders/order_01", "Sipariş #1042")).toEqual([
      { label: "nav.groups.sales", group: true },
      { label: "nav.orders", to: "/orders" },
      { label: "Sipariş #1042", words: true, to: undefined },
    ])
  })

  it("leaves the section's name off a record's title that ends with it", () => {
    const words: Record<string, string> = { "nav.chat": "Sohbet" }
    const steps = trailFor(
      "/chat/conv_01",
      "Kasım satış özeti · Sohbet",
      (key) => words[key] ?? key
    )
    expect(steps[steps.length - 1]).toEqual({
      label: "Kasım satış özeti",
      words: true,
      to: undefined,
    })
  })

  it("ends at the section while the record's page has not named it", () => {
    expect(trailFor("/products/prod_01", undefined)).toEqual([
      { label: "nav.groups.catalog", group: true },
      { label: "nav.products", to: undefined },
    ])
  })

  it("has no group for the home page", () => {
    expect(trailFor("/", undefined)).toEqual([{ label: "nav.dashboard", to: undefined }])
  })
})
