import { n11ProductRow, n11ProductSchema } from "../products"

const parse = (raw: Record<string, unknown>) => n11ProductSchema.parse(raw)

const base = {
  n11ProductId: 501,
  stockCode: "N-SK-1",
  barcode: "869000000009",
  productMainId: "N-PM-1",
  title: "Ekmek Bıçağı",
  status: "Active",
  quantity: 2,
  salePrice: 99.9,
  listPrice: 120,
  vatRate: 10,
  categoryId: 1000,
  categoryName: "Bıçak",
  images: ["https://cdn.example/n.jpg", { url: "ftp://x/y.jpg" }],
  attributes: [
    { id: 1, name: "Marka", value: "Atölye" },
    { name: "Renk", value: "Gri" },
    { name: "Malzeme", customValue: "Çelik" },
  ],
}

describe("N11 product rows", () => {
  it("reads a SKU as the import's row keyed by its stock code", () => {
    expect(n11ProductRow(parse(base))).toMatchObject({
      groupKey: "N-PM-1",
      listingKey: "N-SK-1",
      barcode: "869000000009",
      remoteListingId: "501",
      brand: { id: null, name: "Atölye" },
      category: { id: "1000", name: "Bıçak" },
      options: { Renk: "Gri" },
      attributes: { Malzeme: "Çelik" },
      images: ["https://cdn.example/n.jpg"],
      salePrice: 9_990,
      listPrice: 12_000,
      state: "on_sale",
    })
  })

  it("groups a SKU without a main id alone, and drops one without a stock code", () => {
    expect(n11ProductRow(parse({ ...base, productMainId: null }))?.groupKey).toBe("N-SK-1")
    expect(n11ProductRow(parse({ ...base, stockCode: null }))).toBeNull()
  })

  it("reads an unknown status as unknown and a deleted one as archived", () => {
    expect(n11ProductRow(parse({ ...base, status: "Whatever" }))?.state).toBe("unknown")
    expect(n11ProductRow(parse({ ...base, status: "Deleted" }))?.state).toBe("archived")
  })

  it("refuses a negative price", () => {
    expect(n11ProductSchema.safeParse({ ...base, salePrice: -1 }).success).toBe(false)
  })
})
