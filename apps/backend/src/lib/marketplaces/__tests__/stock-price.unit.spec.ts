import {
  listingSettingsInputSchema,
  listingSettingsOf,
  mergedListingSettings,
} from "../listing-settings"
import {
  applyPriceRule,
  channelQuantity,
  listingOverrideOf,
  PRICE_MAX_KURUS,
  refusedHash,
  roundPrice,
  stockPriceHash,
  termsOf,
} from "../stock-price"

describe("roundPrice", () => {
  it("keeps the kuruş with no rounding", () => {
    expect(roundPrice(13_890.4, "none")).toBe(13_890)
  })

  it("rounds up to a whole lira, never down", () => {
    expect(roundPrice(13_801, "whole")).toBe(13_900)
    expect(roundPrice(13_800, "whole")).toBe(13_800)
  })

  it("ends in ,90 or ,99 at or above the price", () => {
    expect(roundPrice(13_850, "x90")).toBe(13_890)
    expect(roundPrice(13_895, "x90")).toBe(13_990)
    expect(roundPrice(13_890, "x90")).toBe(13_890)
    expect(roundPrice(13_850, "x99")).toBe(13_899)
    expect(roundPrice(13_899, "x99")).toBe(13_899)
  })
})

describe("applyPriceRule", () => {
  it("adds the percent, then the fixed amount, then rounds (120 ₺ → 138,90 ₺)", () => {
    expect(applyPriceRule(12_000, { percent: 15, fixed: 0, rounding: "x90" })).toBe(13_890)
    expect(applyPriceRule(12_000, { percent: 10, fixed: 500, rounding: "none" })).toBe(13_700)
  })

  it("comes to nothing at zero or below", () => {
    expect(applyPriceRule(1_000, { percent: -50, fixed: -600, rounding: "none" })).toBeNull()
  })

  it("comes to nothing past the highest price a line may carry (C2)", () => {
    const rule = { percent: 0, fixed: 0, rounding: "none" as const }
    expect(applyPriceRule(PRICE_MAX_KURUS, rule)).toBe(PRICE_MAX_KURUS)
    expect(applyPriceRule(PRICE_MAX_KURUS + 1, rule)).toBeNull()
  })
})

describe("channelQuantity", () => {
  it("holds the buffer back and never goes below zero", () => {
    expect(channelQuantity(10, 3, null)).toEqual({ quantity: 7, clipped: false })
    expect(channelQuantity(2, 3, null)).toEqual({ quantity: 0, clipped: false })
  })

  it("cuts to the marketplace's ceiling as a warning", () => {
    expect(channelQuantity(25_000, 0, 20_000)).toEqual({ quantity: 20_000, clipped: true })
  })
})

describe("the listing's override", () => {
  const settings = listingSettingsOf({ price_percent: 10, stock_buffer: 2 })

  it("stands over the channel's rule part by part", () => {
    const terms = termsOf(settings, listingOverrideOf({ price_percent: 20 }))
    expect(terms.rule).toEqual({ percent: 20, fixed: 0, rounding: "none" })
    expect(terms.buffer).toBe(2)
    expect(terms.fixedSale).toBeNull()
  })

  it("is read leniently: anything unknown is no override", () => {
    expect(listingOverrideOf({ price_percent: "x" })).toEqual({})
    expect(listingOverrideOf(null)).toEqual({})
    // The channel's limits hold on a listing's own values too (C2, D1)
    expect(listingOverrideOf({ sale_price: PRICE_MAX_KURUS + 1 })).toEqual({})
    expect(listingOverrideOf({ price_percent: 12.345 })).toEqual({})
    expect(listingOverrideOf({ price_percent: 12.34 })).toEqual({ price_percent: 12.34 })
    expect(termsOf(settings, listingOverrideOf({ sale_price: 9_990 })).fixedSale).toBe(9_990)
  })
})

describe("stockPriceHash", () => {
  it("is the same for the same values and differs on any of them", () => {
    const values = { quantity: 3, salePrice: 100, listPrice: 120, currency: "TRY" }
    expect(stockPriceHash(values)).toBe(stockPriceHash({ ...values }))
    expect(stockPriceHash(values)).not.toBe(stockPriceHash({ ...values, listPrice: 100 }))
    expect(refusedHash(stockPriceHash(values))).toMatch(/^refused:/)
  })
})

describe("listing settings", () => {
  it("reads field by field: one bad field is its default, the rest stand", () => {
    expect(listingSettingsOf({ vat_rate: 10, price_percent: 999, stock_buffer: 4 })).toEqual({
      vat_rate: 10,
      cargo_company_id: null,
      price_percent: 0,
      price_fixed: 0,
      price_rounding: "none",
      stock_buffer: 4,
      fulfillment_mode: "marketplace_label",
      invoice_by: "external",
      invoice_delivery: "link",
    })
  })

  it("saves only the fields sent and keeps other features' keys", () => {
    const stored = { vat_rate: 10, price_percent: 15, invoice_by: "ours" }
    const input = listingSettingsInputSchema.parse({ vat_rate: 20, cargo_company_id: "10" })
    expect(mergedListingSettings(stored, input)).toMatchObject({
      vat_rate: 20,
      cargo_company_id: "10",
      price_percent: 15,
      invoice_by: "ours",
    })
  })

  it("refuses unknown fields and out-of-range values on save", () => {
    expect(listingSettingsInputSchema.safeParse({ price: 1 }).success).toBe(false)
    expect(listingSettingsInputSchema.safeParse({ price_percent: 12.345 }).success).toBe(false)
    expect(listingSettingsInputSchema.safeParse({ stock_buffer: -1 }).success).toBe(false)
    expect(listingSettingsInputSchema.safeParse({ price_rounding: "x95" }).success).toBe(false)
    expect(listingSettingsInputSchema.safeParse({ price_percent: 12.5 }).success).toBe(true)
    expect(listingSettingsInputSchema.safeParse({ invoice_by: "mine" }).success).toBe(false)
    expect(listingSettingsInputSchema.safeParse({ invoice_delivery: "fax" }).success).toBe(false)
    expect(
      listingSettingsInputSchema.safeParse({ invoice_by: "ours", invoice_delivery: "file" }).success
    ).toBe(true)
  })
})
