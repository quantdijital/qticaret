import { describe, expect, it } from "vitest"
import { PLACED } from "./customer-messages.fixtures"
import {
  TRANSACTIONAL_ADDABLE,
  layoutTokens,
  senderOf,
  starterLayout,
  systemBlockId,
} from "./message-layout"

describe("an order e-mail's layout in blocks (docs/27 M3)", () => {
  it("starts from today's e-mail: the logo, the parts in their order, the footer", () => {
    const layout = starterLayout(["message", "order_summary", "order_link"])
    expect(layout.blocks).toEqual([
      { kind: "header", id: "header", align: "center" },
      { kind: "system", id: "smessage", part: "message" },
      { kind: "system", id: "sordersummary", part: "order_summary" },
      { kind: "system", id: "sorderlink", part: "order_link" },
      { kind: "footer", id: "footer" },
    ])
  })

  it("names a system block as the backend does, within 16 characters", () => {
    // apps/backend/src/lib/email-design/transactional.ts `systemBlockId`
    expect(systemBlockId("parcel_contents")).toBe("sparcelcontents")
    expect(systemBlockId("returns_info")).toBe("sreturnsinfo")
    expect(systemBlockId("invoice_link")).toBe("sinvoicelink")
    expect(systemBlockId("a_very_long_part_name_indeed").length).toBe(16)
  })

  it("offers nothing commercial to add: no products, no coupon, no system part", () => {
    expect(TRANSACTIONAL_ADDABLE).not.toContain("products")
    expect(TRANSACTIONAL_ADDABLE).not.toContain("coupon")
    expect(TRANSACTIONAL_ADDABLE).not.toContain("system")
    expect(TRANSACTIONAL_ADDABLE).toEqual(expect.arrayContaining(["heading", "text", "button"]))
  })

  it("offers the message's own tokens, with their samples, and the shop's name as sender", () => {
    const tokens = layoutTokens(PLACED)
    expect(tokens.map((token) => token.name)).toEqual(PLACED.tokens.map((token) => token.name))
    expect(tokens.find((token) => token.name === "sipariş_no")).toEqual({
      name: "sipariş_no",
      label: "{sipariş_no}",
      hint: "1042",
    })
    expect(senderOf(PLACED)).toBe(
      PLACED.tokens.find((token) => token.name === "mağaza_adı")?.sample
    )
    expect(senderOf({ ...PLACED, tokens: [] })).toBe("")
  })
})
