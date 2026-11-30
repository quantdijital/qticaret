import { ETGB_LIMIT, exportLimitOf, valueInEuros, weightInKilograms } from "../export-limit"
import type { ExportLimitFacts } from "../export-limit"

const facts = (over: Partial<ExportLimitFacts> = {}): ExportLimitFacts => ({
  currency: "usd",
  value: "100.00",
  currencyRate: "40",
  euroRate: "45",
  lines: [{ quantity: 1, weight: 500 }],
  weightUnit: "g",
  ...over,
})

/** docs/24 D2-5: micro-export's per-shipment limits, 30.000 € and 600 kg. */
describe("ETGB limit check", () => {
  it("names the limits the law sets", () => {
    expect(ETGB_LIMIT).toEqual({ value_eur: 30_000, weight_kg: 600 })
  })

  it("takes a euro cart's value as it is, without a rate", () => {
    const euros = valueInEuros(facts({ currency: "eur", currencyRate: null, euroRate: null }))
    expect(euros?.toString()).toBe("100")
  })

  it("puts a dollar cart in euros through lira: value × its rate ÷ the euro's", () => {
    // 45.000 $ × 40 ÷ 45 = 40.000 €
    expect(valueInEuros(facts({ value: "45000" }))?.toString()).toBe("40000")
    expect(exportLimitOf(facts({ value: "45000" }))).toEqual({
      over_value: true,
      over_weight: false,
      exceeded: true,
    })
    // 33.750 $ × 40 ÷ 45 = 30.000 €: at the limit, not past it
    expect(exportLimitOf(facts({ value: "33750" })).exceeded).toBe(false)
    expect(exportLimitOf(facts({ value: "33750.01" })).over_value).toBe(true)
  })

  it("does not weigh the value without both rates, or with a rate that cannot divide", () => {
    for (const rates of [
      { currencyRate: null },
      { euroRate: null },
      { euroRate: "0" },
      { currencyRate: "abc" },
    ]) {
      const check = facts({ value: "1000000", ...rates })
      expect(valueInEuros(check)).toBeNull()
      expect(exportLimitOf(check).over_value).toBe(false)
    }
  })

  it("adds the weights by quantity in the shop's unit, lines without one left out", () => {
    const lines = [
      { quantity: 3, weight: 200_000 },
      { quantity: 2, weight: null },
      { quantity: 1, weight: 0 },
      { quantity: 1, weight: Number.NaN },
    ]
    expect(weightInKilograms(lines, "g")).toBe(600)
    expect(weightInKilograms(lines, "kg")).toBe(600_000)
    expect(weightInKilograms([{ quantity: 2, weight: null }], "g")).toBe(0)
    // 600 kg is the limit itself; a gram more is past it
    expect(exportLimitOf(facts({ lines })).over_weight).toBe(false)
    expect(exportLimitOf(facts({ lines: [...lines, { quantity: 1, weight: 1 }] }))).toEqual({
      over_value: false,
      over_weight: true,
      exceeded: true,
    })
    expect(
      exportLimitOf(facts({ lines: [{ quantity: 2, weight: 301 }], weightUnit: "kg" }))
    ).toMatchObject({ over_weight: true, exceeded: true })
  })

  it("passes a small cart, and one whose lines have no weight", () => {
    expect(exportLimitOf(facts())).toEqual({
      over_value: false,
      over_weight: false,
      exceeded: false,
    })
    expect(exportLimitOf(facts({ lines: [{ quantity: 5, weight: null }] })).exceeded).toBe(false)
  })
})
