import { convertPrice, decimalUnits } from "../price"

/** docs/24 §3 D1-2: lira price ÷ TCMB rate × (1 + margin), rounded as the shop chose. */
describe("convertPrice", () => {
  const RATE = "42.4776"

  it.each([
    ["to the cent", 1000, 0, "none", 23.54],
    ["up to x.99", 1000, 0, "ninety_nine", 23.99],
    ["up to a whole unit", 1000, 0, "whole", 24],
    ["with a margin, to the cent", 1000, 2.5, "none", 24.13],
    ["with a margin, up to x.99", 1000, 2.5, "ninety_nine", 24.99],
    ["with a margin, up to a whole unit", 1000, 2.5, "whole", 25],
    ["a price with kuruş", 899.9, 0, "none", 21.19],
    ["a price given as a string", "899.90", 0, "ninety_nine", 21.99],
  ] as const)("converts %s", (_name, lira, margin, rounding, expected) => {
    expect(convertPrice(lira, RATE, margin, rounding)).toBe(expected)
  })

  it("never rounds below the converted price, and keeps an exact one", () => {
    // 4247.76 / 42.4776 is exactly 100
    expect(convertPrice(4247.76, RATE, 0, "none")).toBe(100)
    expect(convertPrice(4247.76, RATE, 0, "whole")).toBe(100)
    expect(convertPrice(4247.76, RATE, 0, "ninety_nine")).toBe(100.99)
    // A hair over a whole number goes to the next one
    expect(convertPrice(4247.77, RATE, 0, "whole")).toBe(101)
  })

  it("is exact where floats are not", () => {
    // 0.1 + 0.2 style drift would give 0.30000000000000004
    expect(convertPrice("0.3", "1", 0, "none")).toBe(0.3)
    expect(convertPrice("1.1", "1", 10, "none")).toBe(1.21)
  })

  it("never writes a zero price", () => {
    // A kuruş at forty lira a dollar is less than a cent
    expect(() => convertPrice(0.01, RATE, 0, "none")).toThrow("exchange_rates.price_zero")
    // x.99 and whole always give at least something
    expect(convertPrice(0.01, RATE, 0, "ninety_nine")).toBe(0.99)
    expect(convertPrice(0.01, RATE, 0, "whole")).toBe(1)
  })

  it.each([
    ["a zero rate", 100, "0", 0, "exchange_rates.rate_invalid"],
    ["a negative rate", 100, "-42", 0, "exchange_rates.rate_invalid"],
    ["an empty rate", 100, "", 0, "exchange_rates.rate_invalid"],
    ["a rate in another notation", 100, "4.2e1", 0, "exchange_rates.rate_invalid"],
    ["a zero price", 0, RATE, 0, "exchange_rates.amount_invalid"],
    ["a negative price", -5, RATE, 0, "exchange_rates.amount_invalid"],
    ["a negative margin", 100, RATE, -1, "exchange_rates.margin_invalid"],
    ["a margin over 100", 100, RATE, 101, "exchange_rates.margin_invalid"],
  ] as const)("refuses %s", (_name, lira, rate, margin, message) => {
    expect(() => convertPrice(lira, rate, margin, "none")).toThrow(message)
  })
})

describe("decimalUnits", () => {
  it("reads a decimal string as whole units of its scale", () => {
    expect(decimalUnits("42.4776", 6, "rate")).toBe(42_477_600n)
    expect(decimalUnits("42", 6, "rate")).toBe(42_000_000n)
    expect(decimalUnits("42.477600", 4, "rate")).toBe(424_776n)
  })

  it("refuses more digits than the scale keeps", () => {
    expect(() => decimalUnits("1.12345", 4, "rate")).toThrow("exchange_rates.rate_invalid")
  })
})
