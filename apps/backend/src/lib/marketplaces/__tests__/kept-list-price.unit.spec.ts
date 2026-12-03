import { listingSettingsOf } from "../listing-settings"
import { planListing } from "../stock-plan"
import type { PlanInput } from "../stock-plan"
import { keptPricesOf, listingOverrideOf, termsOf } from "../stock-price"

/**
 * Walk defect 2: an adopted listing keeps the marketplace's struck-through
 * price while its sale price is the marketplace's own; it is never dropped
 * on the first send, and a changed sale price falls back to the rule and
 * the ten-day cap.
 */

const kept = { sale_price: 129_950, marketplace_prices: { sale: 129_950, list: 149_900 } }

const base: Omit<PlanInput, "variant"> = {
  listing: {
    status: "active",
    price_override: kept,
    last_sent_price: null,
    last_sent_stock: null,
    zero_guard: true,
  },
  settings: listingSettingsOf({}),
  history: [],
  // After the ten-day rule's start: with no history the cap would show no discount
  today: "2026-12-20",
  maxStock: 20_000,
  currency: "TRY",
}
const stocked = { tracked: true, own: 129_950, selling: 129_950, sellable: 10 }

describe("the marketplace's list price on an adopted listing", () => {
  it("sends the kept list price beside the kept sale price on the first send", () => {
    const plan = planListing({ ...base, variant: stocked })
    expect(plan.ok && plan.values).toEqual({
      quantity: 10,
      salePrice: 129_950,
      listPrice: 149_900,
      currency: "TRY",
    })
    expect(plan.ok && plan.capped).toBeNull()
  })

  it("keeps it on later sends while the sale price stands", () => {
    const plan = planListing({
      ...base,
      listing: { ...base.listing, last_sent_price: 129_950, last_sent_stock: 10 },
      history: [{ day: "2026-12-19", min_price: 129_950, last_price: 129_950, prev_price: null }],
      variant: { ...stocked, sellable: 8 },
    })
    expect(plan.ok && plan.values.listPrice).toBe(149_900)
  })

  it("drops to the rule and the cap once the sale price is another", () => {
    const plan = planListing({
      ...base,
      listing: { ...base.listing, price_override: { ...kept, sale_price: 119_900 } },
      variant: stocked,
    })
    // No history on the channel: no discount may be shown (listPrice = salePrice)
    expect(plan.ok && plan.values).toMatchObject({ salePrice: 119_900, listPrice: 119_900 })
  })

  it("never sends a list price below the sale price", () => {
    const low = { sale_price: 129_950, marketplace_prices: { sale: 129_950, list: 99_900 } }
    const plan = planListing({
      ...base,
      listing: { ...base.listing, price_override: low },
      variant: stocked,
    })
    expect(plan.ok && plan.values).toMatchObject({ salePrice: 129_950, listPrice: 129_950 })
  })

  it("keeps the 0 guard: no stock of ours yet and none sellable sends nothing", () => {
    expect(planListing({ ...base, variant: { ...stocked, sellable: 0 } })).toEqual({
      ok: false,
      issue: null,
    })
  })
})

describe("reading the kept pair", () => {
  it("keeps it out of the override the panel reads and sends back", () => {
    expect(listingOverrideOf(kept)).toEqual({ sale_price: 129_950 })
    expect(keptPricesOf(kept)).toEqual({ sale: 129_950, list: 149_900 })
  })

  it("reads no pair that shows no discount or is malformed", () => {
    expect(keptPricesOf({ marketplace_prices: { sale: 100, list: 100 } })).toBeNull()
    expect(keptPricesOf({ marketplace_prices: { sale: 100, list: "200" } })).toBeNull()
    expect(keptPricesOf(null)).toBeNull()
  })

  it("applies only beside the fixed sale price it came with", () => {
    const settings = listingSettingsOf({})
    const pair = { sale: 129_950, list: 149_900 }
    expect(termsOf(settings, { sale_price: 129_950 }, pair).keptList).toBe(149_900)
    expect(termsOf(settings, { sale_price: 120_000 }, pair).keptList).toBeNull()
    expect(termsOf(settings, {}, pair).keptList).toBeNull()
  })
})
