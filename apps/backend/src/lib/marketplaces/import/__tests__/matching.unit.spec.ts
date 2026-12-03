import {
  classify,
  codeKey,
  foldRows,
  groupRows,
  matchVariant,
  repeatedBarcodes,
  validVariant,
} from "../matching"
import type { OurCatalog, OurVariant } from "../matching"
import { GROUP_IMAGES_MAX } from "../types"
import type { RemoteProduct, RemoteProductRow, RemoteVariant } from "../types"

const row = (over: Partial<RemoteProductRow> = {}): RemoteProductRow => ({
  groupKey: "G1",
  listingKey: "869000000001",
  barcode: "869000000001",
  stockCode: "SK-1",
  remoteListingId: "r1",
  title: "Şef Bıçağı",
  description: "<p>Keskin</p>",
  brand: { id: "b1", name: "Atölye" },
  category: { id: "c1", name: "Bıçak" },
  options: { Boy: "20 cm" },
  attributes: { Malzeme: "Çelik" },
  images: ["https://cdn.example/1.jpg"],
  quantity: 5,
  salePrice: 125_000,
  listPrice: 150_000,
  vatRate: 20,
  state: "on_sale",
  dimensionalWeight: 1,
  ...over,
})

const ours = (over: Partial<OurCatalog> = {}): OurCatalog => ({
  byBarcode: new Map(),
  bySku: new Map(),
  linkedKeys: new Map(),
  linkedVariants: new Set(),
  ...over,
})

const variant = (
  id: string,
  product: string,
  barcode: string | null,
  sku: string | null
): OurVariant => ({
  variant_id: id,
  product_id: product,
  barcode,
  sku,
})

const remote = (over: Partial<RemoteVariant> = {}): RemoteVariant => ({
  listingKey: "869000000001",
  barcode: "869000000001",
  stockCode: "SK-1",
  remoteListingId: null,
  options: {},
  quantity: 1,
  salePrice: 1000,
  listPrice: null,
  vatRate: 20,
  state: "on_sale",
  ...over,
})

describe("product import matching", () => {
  it("compares codes trimmed and upper case", () => {
    expect(codeKey("  sk-1 ")).toBe("SK-1")
    expect(codeKey("   ")).toBeNull()
    expect(codeKey(null)).toBeNull()
  })

  it("groups rows by their group key, keeping the first row's fields and every picture once", () => {
    const products = groupRows([
      row({ images: ["https://cdn.example/1.jpg"] }),
      row({
        listingKey: "869000000002",
        barcode: "869000000002",
        stockCode: "SK-2",
        images: ["https://cdn.example/1.jpg", "https://cdn.example/2.jpg"],
        state: "archived",
      }),
      row({ groupKey: "G2", title: "Ekmek Bıçağı" }),
    ])
    expect(products).toHaveLength(2)
    expect(products[0]?.variants).toHaveLength(2)
    expect(products[0]?.images).toEqual(["https://cdn.example/1.jpg", "https://cdn.example/2.jpg"])
    expect(products[0]?.state).toBe("on_sale")
  })

  it("is archived only when every variant is", () => {
    const [product] = groupRows([
      row({ state: "archived" }),
      row({ barcode: "2", state: "on_sale" }),
    ])
    expect(product?.state).toBe("on_sale")
  })

  it("finds barcodes repeated across the catalogue", () => {
    const products = groupRows([
      row(),
      row({ groupKey: "G2" }),
      row({ groupKey: "G3", barcode: "9" }),
    ])
    expect([...repeatedBarcodes(products)]).toEqual(["869000000001"])
  })

  it("refuses negative, fractional or oversized numbers", () => {
    expect(validVariant(remote())).toBe(true)
    expect(validVariant(remote({ salePrice: -1 }))).toBe(false)
    expect(validVariant(remote({ salePrice: 10.5 }))).toBe(false)
    expect(validVariant(remote({ quantity: -3 }))).toBe(false)
    expect(validVariant(remote({ salePrice: Number.MAX_SAFE_INTEGER }))).toBe(false)
    expect(validVariant(remote({ vatRate: 120 }))).toBe(false)
  })

  it("matches by barcode first, then by SKU", () => {
    const byBarcode = ours({
      byBarcode: new Map([["869000000001", [variant("v1", "p1", "869000000001", null)]]]),
    })
    expect(matchVariant(remote(), byBarcode)).toEqual({
      kind: "match",
      match: { variant_id: "v1", product_id: "p1", by: "barcode" },
    })
    const bySku = ours({ bySku: new Map([["SK-1", [variant("v2", "p2", null, "sk-1")]]]) })
    expect(matchVariant(remote(), bySku)).toEqual({
      kind: "match",
      match: { variant_id: "v2", product_id: "p2", by: "sku" },
    })
  })

  it("sees a SKU of ours carrying another barcode as a disagreement", () => {
    const catalog = ours({ bySku: new Map([["SK-1", [variant("v2", "p2", "111", "SK-1")]]]) })
    expect(matchVariant(remote(), catalog)).toEqual({ kind: "disagree" })
  })

  it("sees a code two of our products hold as ambiguous", () => {
    const catalog = ours({
      byBarcode: new Map([
        [
          "869000000001",
          [variant("v1", "p1", "869000000001", null), variant("v9", "p9", "869000000001", null)],
        ],
      ]),
    })
    expect(matchVariant(remote(), catalog)).toEqual({ kind: "ambiguous" })
  })

  describe("classify", () => {
    const one = (rows: RemoteProductRow[]) => {
      const [product] = groupRows(rows)
      if (!product) {
        throw new Error("no product")
      }
      return product
    }

    it("creates what nothing of ours meets", () => {
      expect(classify(one([row()]), ours(), new Set(), false)).toMatchObject({
        decision: "create",
        reason: "no_match",
        action: "create",
      })
    })

    it("skips an archived product unless archived ones were asked for", () => {
      const archived = one([row({ state: "archived" })])
      expect(classify(archived, ours(), new Set(), false).reason).toBe("remote_archived")
      expect(classify(archived, ours(), new Set(), true).decision).toBe("create")
    })

    it("links a product every variant of which meets one of ours", () => {
      const catalog = ours({
        byBarcode: new Map([["869000000001", [variant("v1", "p1", "869000000001", null)]]]),
      })
      expect(classify(one([row()]), catalog, new Set(), false)).toMatchObject({
        decision: "link",
        reason: "all_matched",
        target_product_id: "p1",
      })
    })

    it("skips listings already linked on the channel", () => {
      const catalog = ours({
        linkedKeys: new Map([["869000000001", { variant_id: "v1", product_id: "p1" }]]),
      })
      expect(classify(one([row()]), catalog, new Set(), false)).toMatchObject({
        decision: "skip",
        reason: "already_linked",
      })
    })

    it("leaves a partial match, split products and bad data to the shop", () => {
      const two = [row(), row({ listingKey: "2", barcode: "2", stockCode: "SK-2" })]
      const partial = ours({
        byBarcode: new Map([["869000000001", [variant("v1", "p1", "869000000001", null)]]]),
      })
      expect(classify(one(two), partial, new Set(), false)).toMatchObject({
        decision: "conflict",
        reason: "partial_match",
        action: null,
      })
      const split = ours({
        byBarcode: new Map([
          ["869000000001", [variant("v1", "p1", "869000000001", null)]],
          ["2", [variant("v2", "p2", "2", null)]],
        ]),
      })
      expect(classify(one(two), split, new Set(), false).reason).toBe("cross_product")
      expect(classify(one([row({ salePrice: -5 })]), ours(), new Set(), false).reason).toBe(
        "invalid_data"
      )
      expect(classify(one([row({ title: " " })]), ours(), new Set(), false).reason).toBe(
        "invalid_data"
      )
      expect(
        classify(one([row({ barcode: null, stockCode: null })]), ours(), new Set(), false).reason
      ).toBe("missing_identifiers")
      expect(classify(one([row()]), ours(), new Set(["869000000001"]), false).reason).toBe(
        "duplicate_barcode"
      )
    })

    it("names a SKU of ours that carries another barcode", () => {
      const catalog = ours({ bySku: new Map([["SK-1", [variant("v2", "p2", "111", "SK-1")]]]) })
      expect(classify(one([row()]), catalog, new Set(), false).reason).toBe("sku_taken")
    })
  })

  describe("foldRows (review O3)", () => {
    it("keeps a group's heavy content once and counts it, pictures capped", () => {
      const groups = new Map<string, RemoteProduct>()
      const images = Array.from(
        { length: 30 },
        (_, index) => `https://cdn.example/${String(index)}.jpg`
      )
      const first = foldRows(groups, [row({ images })])
      const again = foldRows(groups, [
        row({ barcode: "2", listingKey: "2", description: "<p>long</p>".repeat(100), images }),
      ])
      const [product] = [...groups.values()]
      expect(product?.variants).toHaveLength(2)
      expect(product?.images).toHaveLength(GROUP_IMAGES_MAX)
      expect(product?.description).toBe("<p>Keskin</p>")
      expect(first).toBeGreaterThan(0)
      // The later row's description is not kept, and no picture past the cap
      expect(again).toBe(0)
    })
  })

  it("compares SKUs and barcodes in any case, trimmed (review O2)", () => {
    expect(codeKey(" abc-1 ")).toBe(codeKey("ABC-1"))
    const catalog = ours({
      bySku: new Map([
        [codeKey("t123-nobarcode") ?? "", [variant("v1", "p1", null, "t123-nobarcode")]],
      ]),
    })
    const [product] = groupRows([
      row({ barcode: null, listingKey: null, stockCode: "T123-NOBARCODE" }),
    ])
    if (!product) throw new Error("no product")
    expect(classify(product, catalog, new Set(), false)).toMatchObject({
      decision: "link",
      target_product_id: "p1",
    })
  })
})
