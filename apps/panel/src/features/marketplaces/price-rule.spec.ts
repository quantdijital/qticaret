import { describe, expect, it } from "vitest"
import {
  parseLira,
  previewPrice,
  priceRuleBody,
  priceRuleSchema,
  priceRuleValues,
  roundPrice,
} from "./price-rule"

describe("price rule form", () => {
  it("reads lira typed either way", () => {
    expect(parseLira("9,90")).toBe(990)
    expect(parseLira("12.5")).toBe(1250)
    expect(parseLira("-3")).toBe(-300)
    expect(parseLira("abc")).toBeNull()
    expect(parseLira("1,234")).toBeNull()
  })

  it("shows the saved rule and sends only its own fields", () => {
    const values = priceRuleValues({
      vat_rate: 20,
      cargo_company_id: "10",
      price_percent: 12.5,
      price_fixed: 990,
      price_rounding: "x90",
      stock_buffer: 2,
    })
    expect(values).toEqual({
      price_percent: "12,5",
      price_fixed: "9,90",
      price_rounding: "x90",
      stock_buffer: "2",
    })
    expect(priceRuleBody(values)).toEqual({
      price_percent: 12.5,
      price_fixed: 990,
      price_rounding: "x90",
      stock_buffer: 2,
    })
  })

  it("defaults a server without the rule to none", () => {
    expect(priceRuleValues({ vat_rate: 20, cargo_company_id: null })).toEqual({
      price_percent: "0",
      price_fixed: "0",
      price_rounding: "none",
      stock_buffer: "0",
    })
  })

  it("refuses values out of range", () => {
    const ok = { price_percent: "15", price_fixed: "0", price_rounding: "none", stock_buffer: "0" }
    expect(priceRuleSchema.safeParse(ok).success).toBe(true)
    expect(priceRuleSchema.safeParse({ ...ok, price_percent: "-51" }).success).toBe(false)
    expect(priceRuleSchema.safeParse({ ...ok, price_percent: "1,234" }).success).toBe(false)
    expect(priceRuleSchema.safeParse({ ...ok, stock_buffer: "-1" }).success).toBe(false)
    expect(priceRuleSchema.safeParse({ ...ok, price_fixed: "x" }).success).toBe(false)
  })

  it("previews as the server works it out (120 ₺ → 138,90 ₺)", () => {
    const values = {
      price_percent: "15",
      price_fixed: "0",
      price_rounding: "x90" as const,
      stock_buffer: "0",
    }
    expect(previewPrice(12_000, values)).toBe(13_890)
    expect(roundPrice(13_801, "whole")).toBe(13_900)
    expect(previewPrice(1_000, { ...values, price_percent: "-50", price_fixed: "-6" })).toBeNull()
  })
})
