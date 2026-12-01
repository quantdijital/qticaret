import { buildListing, categoryOf } from "../listing-build"
import type { BuildContext, ProductSnapshot, VariantSnapshot } from "../listing-build"
import { productVatRate } from "../listing-settings"
import type { AttributeMap } from "../mapping"
import { TRENDYOL_LISTING_RULES } from "../trendyol/listings"
import type { RemoteAttribute } from "../types"

const attribute = (id: string, extra: Partial<RemoteAttribute> = {}): RemoteAttribute => ({
  id,
  name: `A${id}`,
  required: true,
  allow_custom: false,
  varianter: false,
  slicer: false,
  values: [],
  ...extra,
})

const MAP: AttributeMap = {
  "47": { kind: "option", option_title: "Renk", values: { Siyah: "4701" } },
  "338": { kind: "attribute", attribute_key: "material", values: {} },
  "1192": { kind: "field", field: "origin_country", values: { TR: "119201" } },
}

const variant = (extra: Partial<VariantSnapshot> = {}): VariantSnapshot => ({
  id: "variant_1",
  sku: "SKU-1",
  barcode: "8690000000001",
  manageInventory: true,
  options: { Renk: "Siyah" },
  tryPrice: 12_050,
  ...extra,
})

const product = (extra: Partial<ProductSnapshot> = {}): ProductSnapshot => ({
  id: "prod_1",
  title: "Çelik bıçak",
  description: "Açıklama",
  brand: { id: "brand_1", name: "Örnek" },
  fields: { origin_country: "TR" },
  categoryIds: ["pcat_a"],
  primaryCategoryId: null,
  images: [
    { id: "file_1", url: "https://cdn.example/1.jpg", width: 1200, height: 1800, bytes: 1000 },
  ],
  attributes: { material: ["Çelik"] },
  desi: 1.4,
  variants: [variant()],
  ...extra,
})

const context = (extra: Partial<BuildContext> = {}): BuildContext => ({
  rules: TRENDYOL_LISTING_RULES,
  maps: new Map([["pcat_a", { remote_category_id: "100", attribute_map: MAP }]]),
  attributes: new Map([
    [
      "100",
      [
        attribute("47"),
        attribute("338", { allow_custom: true }),
        attribute("1192"),
        attribute("9", { required: false }),
      ],
    ],
  ]),
  brands: new Map([["brand_1", { remote_id: "101", remote_name: "Örnek Marka" }]]),
  override: null,
  settings: { vat_rate: 20, cargo_company_id: "10" },
  frozenKey: null,
  op: "create",
  now: new Date("2026-12-01T12:00:00Z"),
  ...extra,
})

const codes = (result: ReturnType<typeof buildListing>) =>
  result.ok ? [] : result.issues.map((issue) => `${issue.code}:${issue.field ?? ""}`)

describe("a variant built for a channel", () => {
  it("is the line Trendyol takes, with values mapped and free text where allowed", () => {
    const result = buildListing(product(), variant(), context())
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.payload).toMatchObject({
      op: "create",
      key: "8690000000001",
      groupId: "prod_1",
      stockCode: "SKU-1",
      brandId: "101",
      categoryId: "100",
      dimensionalWeight: 2,
      originCountry: "TR",
      salePrice: 12_050,
      quantity: 0,
      attributes: [
        { id: "47", valueId: "4701" },
        { id: "338", text: "Çelik" },
        { id: "1192", valueId: "119201" },
      ],
    })
    expect(result.warnings).toEqual([])
  })

  it("stops a variant without a barcode, untracked, or without a lira price", () => {
    const result = buildListing(
      product(),
      variant({ barcode: null, manageInventory: false, tryPrice: null }),
      context()
    )
    expect(codes(result)).toEqual([
      "barcode_missing:barcode",
      "inventory_untracked:manage_inventory",
      "no_try_price:prices",
    ])
  })

  it("never changes the frozen key: a new barcode is key_changed", () => {
    const result = buildListing(product(), variant(), context({ frozenKey: "111", op: "update" }))
    expect(codes(result)).toEqual(["key_changed:barcode"])
  })

  it("names a required attribute without a value, and a missing mapping", () => {
    expect(codes(buildListing(product(), variant({ options: {} }), context()))).toEqual([
      "missing_attribute:attributes.47",
    ])
    expect(codes(buildListing(product({ categoryIds: ["pcat_x"] }), variant(), context()))).toEqual(
      ["mapping_missing:categories"]
    )
  })

  it("needs the brand mapped and a carrier", () => {
    const result = buildListing(
      product(),
      variant(),
      context({ brands: new Map(), settings: { vat_rate: 20, cargo_company_id: null } })
    )
    expect(codes(result)).toEqual(["brand_unknown:brand", "missing_attribute:cargo_company_id"])
  })

  it("warns of a missing origin country before 16.12.2026 and stops after", () => {
    const noOrigin = product({ fields: {} })
    const map: AttributeMap = { ...MAP }
    delete map["1192"]
    const before = buildListing(
      noOrigin,
      variant(),
      context({
        maps: new Map([["pcat_a", { remote_category_id: "100", attribute_map: map }]]),
        attributes: new Map([["100", [attribute("47"), attribute("338", { allow_custom: true })]]]),
      })
    )
    expect(before.ok && before.warnings.map((issue) => issue.field)).toEqual(["origin_country"])
    const after = buildListing(
      noOrigin,
      variant(),
      context({ now: new Date("2026-12-16T00:00:00+03:00") })
    )
    expect(codes(after)).toContain("missing_attribute:origin_country")
  })

  it("checks the images: none, over 5 MB, too small, not https", () => {
    expect(codes(buildListing(product({ images: [] }), variant(), context()))).toEqual([
      "image_invalid:images",
    ])
    const images = [
      { id: "a", url: "https://x/a.jpg", width: 1200, height: 1800, bytes: 6 * 1024 * 1024 },
      { id: "b", url: "https://x/b.jpg", width: 300, height: 300, bytes: 1 },
      { id: "c", url: "http://x/c.jpg", width: null, height: null, bytes: null },
      { id: "d", url: "https://x/d.jpg", width: null, height: null, bytes: null },
    ]
    expect(codes(buildListing(product({ images }), variant(), context()))).toEqual([
      "image_invalid:images.a",
      "image_invalid:images.b",
      "image_invalid:images.c",
    ])
  })

  it("updates without price or stock; the hash ignores image URLs", () => {
    const first = buildListing(
      product(),
      variant(),
      context({ op: "update", frozenKey: "8690000000001" })
    )
    const moved = product({
      images: [
        { id: "file_1", url: "https://cdn2.example/1.webp", width: 1200, height: 1800, bytes: 1 },
      ],
    })
    const second = buildListing(
      moved,
      variant(),
      context({ op: "update", frozenKey: "8690000000001" })
    )
    expect(first.ok && second.ok).toBe(true)
    if (!first.ok || !second.ok) return
    expect(first.payload).not.toHaveProperty("salePrice")
    expect(second.hash).toBe(first.hash)
  })

  it("sends only a published product (review D2)", () => {
    expect(codes(buildListing(product({ published: false }), variant(), context()))).toEqual([
      "product_not_published:status",
    ])
    expect(buildListing(product({ published: true }), variant(), context()).ok).toBe(true)
  })

  it("sends the product's own VAT rate, else the channel's", () => {
    const own = buildListing(product({ vatRate: 10 }), variant(), context())
    const none = buildListing(product({ vatRate: null }), variant(), context())
    expect(own.ok && own.payload.vatRate).toBe(10)
    expect(none.ok && none.payload.vatRate).toBe(20)
  })
})

describe("a product's own VAT rate", () => {
  const rates = {
    byType: new Map([
      ["ptyp_book", 10],
      ["ptyp_old", 8],
    ]),
    fallback: 20,
  }

  it("is its type's rate, else the shop's default", () => {
    expect(productVatRate("ptyp_book", rates)).toBe(10)
    expect(productVatRate("ptyp_other", rates)).toBe(20)
    expect(productVatRate(null, rates)).toBe(20)
  })

  it("is null when the marketplace does not take it or the shop has none", () => {
    expect(productVatRate("ptyp_old", rates)).toBeNull()
    expect(productVatRate(null, { byType: new Map(), fallback: null })).toBeNull()
  })
})

describe("the category a product is listed under", () => {
  const maps = new Map([
    ["pcat_a", { remote_category_id: "100", attribute_map: {} }],
    ["pcat_b", { remote_category_id: "200", attribute_map: {} }],
  ])

  it("is its primary category's map when it has several", () => {
    const of = (primary: string | null) =>
      categoryOf(
        { categoryIds: ["pcat_b", "pcat_a"], primaryCategoryId: primary },
        { maps, override: null }
      )?.remote
    expect(of("pcat_b")).toBe("200")
    expect(of(null)).toBe("100")
    // A primary category the product left counts as none
    expect(of("pcat_c")).toBe("100")
  })

  it("is the product's override over any mapping", () => {
    expect(
      categoryOf({ categoryIds: ["pcat_a"], primaryCategoryId: null }, { maps, override: "300" })
    ).toEqual({ remote: "300", map: {}, categoryId: null })
  })
})
