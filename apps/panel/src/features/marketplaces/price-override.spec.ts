import { describe, expect, it } from "vitest"
import type { ListingSettings } from "./listings-api"
import { overrideBody, overrideError, overrideFormOf, overridePreview } from "./price-override"

const settings: ListingSettings = {
  vat_rate: 20,
  cargo_company_id: null,
  price_percent: 10,
  price_fixed: 0,
  price_rounding: "whole",
  stock_buffer: 0,
}

describe("a listing's own price (T-P4)", () => {
  it("reads the saved choice back: none, a rule of its own, a price by hand", () => {
    expect(overrideFormOf(null, settings)).toMatchObject({ mode: "channel", percent: "10" })
    expect(overrideFormOf({ price_percent: 12.5, price_fixed: 990 }, settings)).toMatchObject({
      mode: "rule",
      percent: "12,5",
      fixed: "9,90",
      rounding: "whole",
    })
    expect(overrideFormOf({ sale_price: 49_990 }, settings)).toMatchObject({
      mode: "fixed",
      sale: "499,90",
    })
  })

  it("sends only the choice, keeping the listing's own stock buffer", () => {
    const form = overrideFormOf({ stock_buffer: 2 }, settings)
    expect(overrideBody(form, { stock_buffer: 2 })).toEqual({ stock_buffer: 2 })
    expect(overrideBody({ ...form, mode: "fixed", sale: "1250" }, { stock_buffer: 2 })).toEqual({
      stock_buffer: 2,
      sale_price: 125_000,
    })
    expect(
      overrideBody({ ...form, mode: "rule", percent: "-5", fixed: "3", rounding: "x90" }, null)
    ).toEqual({ price_percent: -5, price_fixed: 300, price_rounding: "x90" })
    expect(overrideBody({ ...form, mode: "channel" }, { sale_price: 100 })).toBeNull()
  })

  it("names what is wrong before sending", () => {
    const form = overrideFormOf(null, settings)
    expect(overrideError(form)).toBeNull()
    expect(overrideError({ ...form, mode: "rule", percent: "500" })).toBe(
      "marketplaces.priceOverride.ruleInvalid"
    )
    expect(overrideError({ ...form, mode: "fixed", sale: "0" })).toBe(
      "marketplaces.priceOverride.saleInvalid"
    )
  })

  it("previews the channel's rule, its own, or the price typed", () => {
    const form = overrideFormOf(null, settings)
    expect(overridePreview(form, 10_050, settings)).toBe(11_100)
    expect(
      overridePreview({ ...form, mode: "rule", percent: "0", fixed: "0" }, 10_050, settings)
    ).toBe(10_100)
    expect(overridePreview({ ...form, mode: "fixed", sale: "99,90" }, null, settings)).toBe(9_990)
    expect(overridePreview(form, null, settings)).toBeNull()
  })
})
