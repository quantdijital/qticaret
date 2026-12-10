import { heldForStock, remoteQuantityOf, resolvedWarnings, withOurQuantities } from "../stock-check"
import type { ItemVariant } from "../types"

const variant = (over: Partial<ItemVariant> = {}): ItemVariant => ({
  listing_key: "B-1",
  barcode: "B-1",
  stock_code: "S-1",
  remote_listing_id: null,
  options: {},
  quantity: 3,
  sale_price: 24_990,
  list_price: 24_990,
  vat_rate: 20,
  match: null,
  already_linked: false,
  ...over,
})

describe("the stock rule of an adopted listing (review C2)", () => {
  it("holds when ours is below the marketplace's on any variant, 0 included", () => {
    expect(heldForStock([{ remote: 3, ours: 1 }])).toBe(true)
    expect(heldForStock([{ remote: 3, ours: 0 }])).toBe(true)
    expect(
      heldForStock([
        { remote: 3, ours: 5 },
        { remote: 2, ours: 1 },
      ])
    ).toBe(true)
  })

  it("does not hold when ours is equal or more, or untracked (no stock is sent)", () => {
    expect(heldForStock([{ remote: 3, ours: 3 }])).toBe(false)
    expect(heldForStock([{ remote: 3, ours: 9 }])).toBe(false)
    expect(heldForStock([{ remote: 3, ours: null }])).toBe(false)
    expect(heldForStock([{ remote: 0, ours: 0 }])).toBe(false)
  })

  it("keeps our number beside the marketplace's on the adopted variants only", () => {
    const out = withOurQuantities([variant(), variant({ listing_key: "B-2" })], new Map([[0, 1]]))
    expect(out[0]).toMatchObject({ quantity: 3, our_quantity: 1 })
    expect(out[1]).not.toHaveProperty("our_quantity")
  })

  it("finds the marketplace's number by the listing key in any case", () => {
    const variants = [variant({ listing_key: "abc-1", quantity: 7 })]
    expect(remoteQuantityOf(variants, " ABC-1 ")).toBe(7)
    expect(remoteQuantityOf(variants, "other")).toBeNull()
    expect(remoteQuantityOf(variants, null)).toBeNull()
  })

  it("says the choice once the shop made it", () => {
    expect(resolvedWarnings(["image_failed", "stock_mismatch"])).toEqual([
      "image_failed",
      "stock_resolved",
    ])
    expect(resolvedWarnings(["stock_resolved"])).toEqual(["stock_resolved"])
  })
})
