import { describe, expect, it } from "vitest"
import { movedPart, movedTo } from "./moved"

const target = (thrown: unknown) => (thrown as { options: Record<string, unknown> }).options

describe("the settings screens that moved into Eklentiler", () => {
  it.each([
    ["paytr", "payments"],
    ["bank_transfer", "payments"],
    ["aras", "shipping"],
    ["meta", "marketing"],
    ["netgsm", "messaging"],
  ] as const)("opens %s's Kurulum from its old page", (id, category) => {
    expect(target(movedTo(id, category))).toMatchObject({
      to: "/extensions/$id",
      params: { id },
      search: { part: "setup" },
    })
  })

  it("opens the category for an id it does not know", () => {
    expect(target(movedTo("sendeo", "shipping"))).toMatchObject({
      to: "/extensions",
      search: { category: "shipping" },
    })
  })

  it.each([
    ["payments", "installments", "installments"],
    ["payments", "payment-links", "payment_links"],
    ["marketing", "feeds", "product_feeds"],
    ["marketing", "carts", "abandoned_cart"],
    ["marketing", "bulk", "bulk_messages"],
    ["einvoice", "accounting", "accounting_package"],
  ] as const)("sends %s?part=%s to %s", (page, part, id) => {
    expect(target(movedPart(page, part, "payments"))).toMatchObject({ params: { id } })
  })

  it("sends an old page with no tab, or one with no entry, to the category", () => {
    expect(target(movedPart("payments", undefined, "payments"))).toMatchObject({
      to: "/extensions",
      search: { category: "payments" },
    })
    expect(target(movedPart("marketing", "conversions", "marketing"))).toMatchObject({
      to: "/extensions",
      search: { category: "marketing" },
    })
  })
})
