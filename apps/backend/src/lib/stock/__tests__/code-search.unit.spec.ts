import { itemIdsOf, mergeItemRows, variantCodeFilter } from "../code-search"

describe("the stock list's search by barcode (adr/0094 §8)", () => {
  it("looks for the search in the variant's barcode, EAN and UPC, wildcards taken literally", () => {
    expect(variantCodeFilter("869_1%")).toEqual({
      $or: [
        { barcode: { $ilike: "%869\\_1\\%%" } },
        { ean: { $ilike: "%869\\_1\\%%" } },
        { upc: { $ilike: "%869\\_1\\%%" } },
      ],
    })
  })

  it("collects the variants' items once, skipping empty links", () => {
    expect(
      itemIdsOf([
        { inventory_items: [{ inventory_item_id: "iitem_1" }, null] },
        { inventory_items: [{ inventory_item_id: "iitem_1" }, { inventory_item_id: "iitem_2" }] },
        { inventory_items: null },
        {},
      ])
    ).toEqual(["iitem_1", "iitem_2"])
  })

  it("adds the items found by a code to the search's, each once and newest first", () => {
    const found = [
      { id: "a", created_at: "2026-12-03T00:00:00Z" },
      { id: "b", created_at: "2026-12-01T00:00:00Z" },
    ]
    const byCode = [
      { id: "b", created_at: "2026-12-01T00:00:00Z" },
      { id: "c", created_at: "2026-12-02T00:00:00Z" },
    ]
    expect(mergeItemRows(found, byCode, 10).map((row) => row.id)).toEqual(["a", "c", "b"])
    expect(mergeItemRows(found, byCode, 2).map((row) => row.id)).toEqual(["a", "c"])
  })

  it("keeps the search's own rows and order when no code adds anything", () => {
    const found = [{ id: "b" }, { id: "a" }]
    expect(mergeItemRows(found, [{ id: "a" }], 10)).toEqual(found)
  })
})
