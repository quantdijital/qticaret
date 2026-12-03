import { classify, groupRows } from "../matching"
import type { OurCatalog } from "../matching"
import type { RemoteProductRow } from "../types"

/**
 * Walk defect 3: a variant without the channel's listing key (Trendyol
 * barcode, N11 stock code) is never linked; a group an earlier import
 * made is not offered to link again on a rescan.
 */

const row = (over: Partial<RemoteProductRow> = {}): RemoteProductRow => ({
  groupKey: "G1",
  listingKey: null,
  barcode: null,
  stockCode: "SK-1",
  remoteListingId: "r1",
  title: "Şef Bıçağı",
  description: null,
  brand: null,
  category: null,
  options: {},
  attributes: {},
  images: [],
  quantity: 5,
  salePrice: 125_000,
  listPrice: 150_000,
  vatRate: 20,
  state: "on_sale",
  dimensionalWeight: 1,
  ...over,
})

const one = (rows: RemoteProductRow[]) => {
  const [product] = groupRows(rows)
  if (!product) throw new Error("no product")
  return product
}

// Our product made by the first import: its SKU is the remote stock code
const madeBefore = (groups: string[]): OurCatalog => ({
  byBarcode: new Map(),
  bySku: new Map([["SK-1", [{ variant_id: "v1", product_id: "p1", barcode: null, sku: "SK-1" }]]]),
  linkedKeys: new Map(),
  linkedVariants: new Set(),
  importedGroups: new Set(groups),
})

describe("a keyless group on a rescan", () => {
  it("is already imported when an earlier import made it", () => {
    expect(classify(one([row()]), madeBefore(["G1"]), new Set(), false)).toMatchObject({
      decision: "skip",
      reason: "already_imported",
      action: "skip",
    })
  })

  it("is linked as before when no import made it (a product of the shop's own)", () => {
    expect(classify(one([row()]), madeBefore([]), new Set(), false)).toMatchObject({
      decision: "link",
      reason: "all_matched",
    })
  })

  it("is not skipped while a keyed variant of it is still unlinked", () => {
    const rows = [
      row(),
      row({ listingKey: "8690002", barcode: "8690002", stockCode: "SK-2", options: { B: "2" } }),
    ]
    expect(classify(one(rows), madeBefore(["G1"]), new Set(), false).reason).not.toBe(
      "already_imported"
    )
  })
})
