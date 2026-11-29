import { keptPriceFixes, keptPriceUpdates } from "../locked-prices"
import { regionOutOfStep } from "../sync-region"

describe("kept prices behind a raised lira price (security review M1)", () => {
  const planned = [
    { variant_id: "v1", price_set_id: "ps1", amount: 30.99, previous: null },
    { variant_id: "v2", price_set_id: "ps2", amount: 10.99, previous: null },
    { variant_id: "v3", price_set_id: "ps3", amount: 5.99, previous: null },
  ]

  it("raises a kept price below today's conversion and keeps a higher one", () => {
    const kept = new Map([
      ["ps1", { id: "price_1", amount: 25.99 }],
      ["ps2", { id: "price_2", amount: 12.99 }],
    ])
    // ps3 has no kept price: its line takes the base price, nothing to raise
    expect(keptPriceFixes(planned, kept)).toEqual([
      { price_set_id: "ps1", id: "price_1", amount: 30.99 },
    ])
  })

  it("finds nothing when every kept price is current", () => {
    const kept = new Map([["ps1", { id: "price_1", amount: 30.99 }]])
    expect(keptPriceFixes(planned, kept)).toEqual([])
  })

  it("raises a kept price by id without its rules (Medusa's rule upsert runs out of memory)", () => {
    const [update] = keptPriceUpdates("usd", [
      { price_set_id: "ps1", id: "price_1", amount: 30.99 },
    ])
    expect(update).toEqual({
      priceSetId: "ps1",
      prices: [
        {
          id: "price_1",
          currency_code: "usd",
          amount: 30.99,
          min_quantity: null,
          max_quantity: null,
        },
      ],
    })
    expect(update?.prices[0]).not.toHaveProperty("rules")
  })
})

describe("international region in step with sales (security review H1)", () => {
  it("resyncs only when the region's countries disagree with sales on", () => {
    expect(regionOutOfStep(false, { countries: 3 })).toBe(true)
    expect(regionOutOfStep(true, { countries: 0 })).toBe(true)
    expect(regionOutOfStep(true, null)).toBe(true)
    expect(regionOutOfStep(false, { countries: 0 })).toBe(false)
    expect(regionOutOfStep(true, { countries: 3 })).toBe(false)
    expect(regionOutOfStep(false, null)).toBe(false)
  })
})
