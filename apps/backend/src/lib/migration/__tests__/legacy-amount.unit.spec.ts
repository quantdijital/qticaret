import { amountText, canonicalAmount, currencyDigits } from "../legacy-amount"

/** adr/0042 §4: an old order's amounts answered exact and in one form. */
describe("legacy order amounts", () => {
  it.each([
    ["2599.8", "2599.80"],
    ["1299.9", "1299.90"],
    ["1299.90", "1299.90"],
    ["450", "450.00"],
    ["-50", "-50.00"],
    ["0.125", "0.125"],
    ["10.1000", "10.10"],
    ["007.5", "7.50"],
    ["-0", "0.00"],
    ["1e-7", "1e-7"],
  ])("writes %p as %p", (stored, answered) => {
    expect(canonicalAmount(stored)).toBe(answered)
  })

  it("takes the currency's own decimals", () => {
    expect(currencyDigits("try")).toBe(2)
    expect(currencyDigits("JPY")).toBe(0)
    expect(currencyDigits("xx")).toBe(2)
    expect(canonicalAmount("1500.0", currencyDigits("jpy"))).toBe("1500")
    expect(canonicalAmount("1500.5", 0)).toBe("1500.5")
  })

  it("reads the database's raw value before its number, never through a float", () => {
    // The bigNumber's raw value comes back without trailing zeros
    expect(amountText({ raw_total: { value: "2599.8" }, total: 2599.8 }, "total")).toBe("2599.80")
    expect(amountText({ raw_total: { value: "12345678901234.125" }, total: 1 }, "total")).toBe(
      "12345678901234.125"
    )
    expect(amountText({ raw_total: null, total: null }, "total")).toBeNull()
  })
})
