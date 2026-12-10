import { linkPairs } from "../link-match"
import type { TargetVariant } from "../link-match"
import type { ItemVariant } from "../types"

const remote = (over: Partial<ItemVariant> = {}): ItemVariant => ({
  listing_key: "B1",
  barcode: "B1",
  stock_code: "S1",
  remote_listing_id: null,
  options: { Beden: "M" },
  quantity: 1,
  sale_price: 1000,
  list_price: null,
  vat_rate: 20,
  match: null,
  already_linked: false,
  ...over,
})

const ours = (over: Partial<TargetVariant> & { variant_id: string }): TargetVariant => ({
  barcode: null,
  sku: null,
  options: {},
  ...over,
})

const free = { variants: new Set<string>(), keys: new Set<string>() }

describe("link pairs", () => {
  it("pairs by barcode, then SKU, then option values", () => {
    const result = linkPairs(
      [
        remote({ listing_key: "B1", barcode: "B1", stock_code: null, options: {} }),
        remote({ listing_key: "B2", barcode: "B2", stock_code: "s2", options: {} }),
        remote({ listing_key: "B3", barcode: "B3", stock_code: null, options: { beden: " l " } }),
      ],
      {
        product_id: "p1",
        variants: [
          ours({ variant_id: "v1", barcode: "b1" }),
          ours({ variant_id: "v2", sku: "S2" }),
          ours({ variant_id: "v3", options: { Beden: "L" } }),
        ],
      },
      free
    )
    expect(result).toEqual({
      pairs: [
        { index: 0, variant_id: "v1" },
        { index: 1, variant_id: "v2" },
        { index: 2, variant_id: "v3" },
      ],
      unmatched: 0,
      linked: 0,
    })
  })

  it("never pairs a variant whose code met another product of ours", () => {
    const result = linkPairs(
      [remote({ match: { variant_id: "x", product_id: "p2", by: "barcode" } })],
      { product_id: "p1", variants: [ours({ variant_id: "v1", options: { Beden: "M" } })] },
      free
    )
    expect(result.pairs).toEqual([])
    expect(result.unmatched).toBe(1)
  })

  it("pairs one variant with one variant as they are", () => {
    const result = linkPairs(
      [remote({ options: {} })],
      { product_id: "p1", variants: [ours({ variant_id: "v1" })] },
      free
    )
    expect(result.pairs).toEqual([{ index: 0, variant_id: "v1" }])
  })

  it("leaves what the channel lists already and uses each of ours once", () => {
    const result = linkPairs(
      [
        remote({ already_linked: true }),
        remote({ listing_key: "B2", barcode: "B2" }),
        remote({ listing_key: "B3", barcode: "B3", stock_code: null }),
        remote({ listing_key: "B4", barcode: "B4", stock_code: null }),
      ],
      {
        product_id: "p1",
        variants: [ours({ variant_id: "v1", options: { Beden: "M" } }), ours({ variant_id: "v9" })],
      },
      { variants: new Set(["v9"]), keys: new Set(["B2"]) }
    )
    expect(result.linked).toBe(2)
    expect(result.pairs).toEqual([{ index: 2, variant_id: "v1" }])
    expect(result.unmatched).toBe(1)
  })

  it("does not pair on a key two of ours share", () => {
    const result = linkPairs(
      [remote({ barcode: "X", stock_code: null })],
      {
        product_id: "p1",
        variants: [
          ours({ variant_id: "v1", options: { Beden: "M" } }),
          ours({ variant_id: "v2", options: { Beden: "M" } }),
        ],
      },
      free
    )
    expect(result.pairs).toEqual([])
  })

  it("cannot link a variant without a listing key", () => {
    const result = linkPairs(
      [remote({ listing_key: null })],
      { product_id: "p1", variants: [ours({ variant_id: "v1", barcode: "B1" })] },
      free
    )
    expect(result).toMatchObject({ pairs: [], unmatched: 1 })
  })
})
