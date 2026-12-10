import { trendyolProductRow, trendyolProductSchema, trendyolStateOf } from "../products"

const parse = (raw: Record<string, unknown>) => trendyolProductSchema.parse(raw)

const base = {
  id: 77,
  barcode: "869000000001",
  stockCode: "SK-1",
  productMainId: "PM-1",
  title: "Şef Bıçağı",
  brand: "Atölye",
  brandId: 12,
  categoryName: "Bıçak",
  pimCategoryId: 411,
  images: [{ url: "https://cdn.example/1.jpg" }, { url: "javascript:alert(1)" }],
  attributes: [
    { attributeName: "Beden", attributeValue: "M" },
    { attributeName: "Malzeme", attributeValue: "Çelik" },
  ],
  color: "Siyah",
  approved: true,
  onSale: true,
  quantity: 3,
  salePrice: 1250.5,
  listPrice: 1500,
  vatRate: 20,
}

describe("Trendyol product rows", () => {
  it("reads a line as the import's row, prices in kuruş", () => {
    expect(trendyolProductRow(parse(base))).toEqual({
      groupKey: "PM-1",
      listingKey: "869000000001",
      barcode: "869000000001",
      stockCode: "SK-1",
      remoteListingId: "77",
      title: "Şef Bıçağı",
      description: null,
      brand: { id: "12", name: "Atölye" },
      category: { id: "411", name: "Bıçak" },
      options: { Beden: "M", Renk: "Siyah" },
      attributes: { Malzeme: "Çelik" },
      images: ["https://cdn.example/1.jpg"],
      quantity: 3,
      salePrice: 125_050,
      listPrice: 150_000,
      vatRate: 20,
      state: "on_sale",
      dimensionalWeight: null,
    })
  })

  it("groups by the barcode when there is no main id, and drops a line with no key", () => {
    expect(trendyolProductRow(parse({ ...base, productMainId: null }))?.groupKey).toBe(
      "869000000001"
    )
    expect(
      trendyolProductRow(parse({ ...base, productMainId: null, barcode: null, stockCode: null }))
    ).toBeNull()
  })

  it("reads the listing's state", () => {
    expect(trendyolStateOf(parse({ ...base, archived: true }))).toBe("archived")
    expect(trendyolStateOf(parse({ ...base, locked: true }))).toBe("locked")
    expect(trendyolStateOf(parse({ ...base, rejected: true }))).toBe("rejected")
    expect(trendyolStateOf(parse({ ...base, approved: false }))).toBe("pending")
    expect(trendyolStateOf(parse({ ...base, onSale: false }))).toBe("off_sale")
  })

  it("refuses a negative quantity", () => {
    expect(trendyolProductSchema.safeParse({ ...base, quantity: -1 }).success).toBe(false)
  })
})
