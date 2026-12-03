import { FALLBACK_OPTION, handleCandidates, optionsOf, ourPrice, sheetOf } from "../sheet"
import { importOptionsSchema } from "../types"
import type { ItemVariant } from "../types"

const variant = (over: Partial<ItemVariant> = {}): ItemVariant => ({
  listing_key: "1",
  barcode: "1",
  stock_code: "SK-1",
  remote_listing_id: null,
  options: { Beden: "M" },
  quantity: 4,
  sale_price: 12_550,
  list_price: null,
  vat_rate: 20,
  match: null,
  already_linked: false,
  ...over,
})

const defaults = importOptionsSchema.parse({})

const input = (over: Partial<Parameters<typeof sheetOf>[0]> = {}) => ({
  title: "Şef Bıçağı",
  description: null,
  variants: [variant()],
  options: defaults,
  handle: "sef-bicagi",
  brandHandle: null,
  categoryHandle: null,
  vat: null,
  dropMatchedCodes: false,
  ...over,
})

describe("product import sheet", () => {
  it("prices by the run's rule in kuruş", () => {
    expect(ourPrice(10_000, { price_rule: "same", percent: null })).toBe(10_000)
    expect(ourPrice(10_000, { price_rule: "percent", percent: -10 })).toBe(9_000)
    expect(ourPrice(9_999, { price_rule: "percent", percent: 15 })).toBe(11_499)
    expect(ourPrice(10_000, { price_rule: "none", percent: null })).toBeNull()
    expect(ourPrice(null, { price_rule: "same", percent: null })).toBeNull()
    expect(ourPrice(100, { price_rule: "percent", percent: -100 })).toBeNull()
  })

  it("defaults to a draft, stock in, the marketplace's prices kept", () => {
    expect(defaults).toEqual({
      publish: false,
      import_stock: true,
      price_rule: "same",
      percent: null,
      keep_marketplace_prices: true,
    })
  })

  it("keeps the axes that tell variants apart, else one axis named by the codes", () => {
    expect(
      optionsOf([variant({ options: { Beden: "M" } }), variant({ options: { Beden: "L" } })])
    ).toEqual({
      names: ["Beden"],
      values: [["M"], ["L"]],
      fallback: false,
    })
    const same = optionsOf([
      variant({ barcode: "A", options: { Beden: "M" } }),
      variant({ barcode: "B", options: { Beden: "m" } }),
    ])
    expect(same).toEqual({ names: [FALLBACK_OPTION], values: [["A"], ["B"]], fallback: true })
    expect(optionsOf([variant()]).names).toEqual([])
  })

  it("writes lira prices, stock, a draft and the KDV cell", () => {
    const { sheet, warnings } = sheetOf(input({ vat: "20" }))
    expect(sheet.fields).toMatchObject({ title: "Şef Bıçağı", status: "draft", vat: "20" })
    expect(sheet.variants[0]).toMatchObject({ sku: "SK-1", barcode: "1", price: 125.5, stock: 4 })
    expect(warnings).toEqual([])
  })

  it("publishes only when asked and every variant is priced", () => {
    const publish = { ...defaults, publish: true }
    expect(sheetOf(input({ options: publish })).sheet.fields.status).toBe("published")
    const unpriced = sheetOf(
      input({
        options: publish,
        variants: [variant(), variant({ barcode: "2", sale_price: null })],
      })
    )
    expect(unpriced.sheet.fields.status).toBe("draft")
    expect(unpriced.warnings).toContain("price_missing")
  })

  it("leaves stock out and says so", () => {
    const { sheet, warnings } = sheetOf(input({ options: { ...defaults, import_stock: false } }))
    expect(sheet.variants[0]?.stock).toBeUndefined()
    expect(warnings).toContain("stock_skipped")
  })

  it("drops the codes that met ours when creating anyway", () => {
    const matched = variant({ match: { variant_id: "v1", product_id: "p1", by: "barcode" } })
    const { sheet, warnings } = sheetOf(input({ variants: [matched], dropMatchedCodes: true }))
    expect(sheet.variants[0]?.sku).toBeUndefined()
    expect(sheet.variants[0]?.barcode).toBeUndefined()
    expect(warnings).toContain("codes_dropped")
  })

  it("keeps a code two variants share on the first only", () => {
    const { sheet } = sheetOf(
      input({
        variants: [
          variant({ options: { Beden: "M" } }),
          variant({ options: { Beden: "L" }, stock_code: "sk-1" }),
        ],
      })
    )
    expect(sheet.variants.map((each) => each.sku)).toEqual(["SK-1", undefined])
  })

  it("tries the title's handle, then with the group key, then numbered", () => {
    expect(handleCandidates("Şef Bıçağı", "PM-1")).toEqual([
      "sef-bicagi",
      "sef-bicagi-pm-1",
      "sef-bicagi-pm-1-2",
      "sef-bicagi-pm-1-3",
      "sef-bicagi-pm-1-4",
      "sef-bicagi-pm-1-5",
    ])
    expect(handleCandidates("!!!", "X")[0]).toBe("urun")
  })

  it("reads a 0 price as none: a draft without a price, even with publish on (review O1)", () => {
    expect(ourPrice(0, { price_rule: "same", percent: null })).toBeNull()
    expect(ourPrice(0, { price_rule: "percent", percent: 10 })).toBeNull()
    const zero = sheetOf(
      input({ options: { ...defaults, publish: true }, variants: [variant({ sale_price: 0 })] })
    )
    expect(zero.sheet.fields.status).toBe("draft")
    expect(zero.sheet.variants[0]).not.toHaveProperty("price")
    expect(zero.warnings).toContain("price_missing")
  })
})
