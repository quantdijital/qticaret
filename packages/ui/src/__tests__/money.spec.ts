import { describe, expect, it } from "vitest"
import { formatLira, formatMoney, formatWholeLira, formatWholeMoney } from "../money"

describe("formatLira", () => {
  it("writes lira the Turkish way, from numbers and the API's strings", () => {
    expect(formatLira(1250)).toBe("1.250,00 TL")
    expect(formatLira("80.00")).toBe("80,00 TL")
    expect(formatLira(0.5)).toBe("0,50 TL")
  })

  it("shows nothing odd for a value that is not a number", () => {
    expect(formatLira("abc")).toBe("0,00 TL")
  })
})

describe("formatMoney", () => {
  it("is formatLira, byte for byte, in Turkish lira in Turkish", () => {
    for (const amount of [1250, "80.00", 0.5, 1234567.891, -3, "abc"]) {
      expect(formatMoney(amount)).toBe(formatLira(amount))
      expect(formatMoney(amount, "tr", "TRY")).toBe(formatLira(amount))
      expect(formatMoney(amount, "tr", "try")).toBe(formatLira(amount))
    }
    // What it always wrote: Turkish digit groups, two decimals, "TL" after.
    expect(formatMoney(1234567.891)).toBe("1.234.567,89 TL")
    expect(formatMoney(-3, "tr")).toBe("-3,00 TL")
  })

  it("writes another language its own way, the lira by its sign", () => {
    expect(formatMoney(1250, "en")).toBe("₺1,250.00")
    expect(formatMoney("80.00", "en", "TRY")).toBe("₺80.00")
    expect(formatMoney(1250, "en", "USD")).toBe("$1,250.00")
    expect(formatMoney(1250, "en", "EUR")).toBe("€1,250.00")
  })
})

describe("formatWholeMoney", () => {
  it("rounds, the Turkish lira way in Turkish and Intl's in English", () => {
    expect(formatWholeMoney(1110.4)).toBe("1.110 TL")
    expect(formatWholeMoney(1110.4, "tr", "TRY")).toBe(formatWholeLira(1110.4))
    expect(formatWholeMoney(1110.4, "en")).toBe("₺1,110")
    expect(formatWholeMoney(Number.NaN, "en")).toBe("₺0")
  })
})
