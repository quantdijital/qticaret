import { plannedPrices, suspiciousMove } from "../plan"
import type { PriceRow, VariantPrices } from "../plan"

const price = (row: Partial<PriceRow> & Pick<PriceRow, "id">): PriceRow => ({
  amount: null,
  currency_code: "try",
  rules_count: 0,
  price_list_id: null,
  min_quantity: null,
  max_quantity: null,
  ...row,
})

const variant = (id: string, prices: PriceRow[]): VariantPrices => ({
  id,
  price_set: { id: `pset_${id}`, prices },
})

const TERMS = {
  currency: "usd",
  rate: "40",
  margin_percent: 0,
  rounding: "none" as const,
}

/** docs/24 §3 D1-2: which prices a run writes, and over what. */
describe("plannedPrices", () => {
  it("converts each variant's base lira price and names the base price it overwrites", () => {
    const { planned, skipped } = plannedPrices(
      [
        variant("a", [
          price({ id: "p1", amount: 1000 }),
          price({ id: "p2", amount: 20, currency_code: "usd" }),
        ]),
        variant("b", [price({ id: "p3", amount: 400 })]),
      ],
      TERMS
    )
    expect(skipped).toEqual([])
    expect(planned).toEqual([
      {
        variant_id: "a",
        price_set_id: "pset_a",
        amount: 25,
        previous: { id: "p2", amount: 20 },
      },
      { variant_id: "b", price_set_id: "pset_b", amount: 10, previous: null },
    ])
  })

  it("reads only plain prices: not a sale list, a ruled price or a quantity tier", () => {
    const { planned } = plannedPrices(
      [
        variant("a", [
          price({ id: "sale", amount: 500, price_list_id: "plist_1" }),
          price({ id: "ruled", amount: 600, rules_count: 1 }),
          price({ id: "tier", amount: 700, min_quantity: 10 }),
          price({ id: "base", amount: 800 }),
          price({ id: "kept", amount: 1, currency_code: "usd", rules_count: 1 }),
        ]),
      ],
      TERMS
    )
    expect(planned).toEqual([
      { variant_id: "a", price_set_id: "pset_a", amount: 20, previous: null },
    ])
  })

  it("leaves out a variant without a lira price or whose price would be zero", () => {
    const { planned, skipped } = plannedPrices(
      [
        variant("none", []),
        { id: "no-set", price_set: null },
        variant("tiny", [price({ id: "t", amount: 0.1 })]),
      ],
      TERMS
    )
    expect(planned).toEqual([])
    expect(skipped).toEqual(["none", "no-set", "tiny"])
  })

  it("writes a hand-set price instead of the rate's, lira price or not (D2-1)", () => {
    const { planned, skipped } = plannedPrices(
      [
        variant("a", [
          price({ id: "p1", amount: 1000 }),
          price({ id: "p2", amount: 25, currency_code: "usd" }),
        ]),
        variant("b", []),
        variant("c", [price({ id: "p3", amount: 400 })]),
      ],
      TERMS,
      new Map([
        ["a", 19.5],
        ["b", 7],
      ])
    )
    expect(skipped).toEqual([])
    expect(planned).toEqual([
      { variant_id: "a", price_set_id: "pset_a", amount: 19.5, previous: { id: "p2", amount: 25 } },
      { variant_id: "b", price_set_id: "pset_b", amount: 7, previous: null },
      { variant_id: "c", price_set_id: "pset_c", amount: 10, previous: null },
    ])
  })
})

describe("suspiciousMove", () => {
  it("trusts the first rate and a normal day's move", () => {
    expect(suspiciousMove(null, "42.5")).toBe(false)
    expect(suspiciousMove("42.0", "42.5")).toBe(false)
    expect(suspiciousMove("42.0", "50.4")).toBe(false)
  })

  it("takes a move past a fifth, or a broken rate, for a bad sheet", () => {
    expect(suspiciousMove("42.0", "50.41")).toBe(true)
    expect(suspiciousMove("42.0", "4.2")).toBe(true)
    expect(suspiciousMove("42.0", "0")).toBe(true)
  })
})
