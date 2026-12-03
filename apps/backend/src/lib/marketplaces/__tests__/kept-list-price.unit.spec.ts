import {
  keptDaysLeft,
  keptFate,
  keptListOf,
  keptPairFor,
  keptPricesOf,
  listPriceTooHigh,
} from "../kept-prices"
import { listingSettingsOf } from "../listing-settings"
import { REFERENCE_DAYS } from "../price-reference"
import { planListing } from "../stock-plan"
import type { PlanInput } from "../stock-plan"
import { listingOverrideOf } from "../stock-price"

/**
 * Walk defect 2, PR #690 review C1/O1: an adopted listing keeps the
 * marketplace's struck-through price beside its own sale price for
 * REFERENCE_DAYS from the adoption day, in its own column (never inside
 * `price_override`); after that, or once the sale price changes, the rule
 * and the ten-day cap decide.
 */

const ADOPTED = "2026-12-10"
const pair = { sale: 129_950, list: 149_900, adopted_on: ADOPTED }
const day = (offset: number) =>
  new Date(Date.parse(`${ADOPTED}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10)

const base: Omit<PlanInput, "variant"> = {
  listing: {
    status: "active",
    price_override: { sale_price: 129_950 },
    marketplace_prices: pair,
    last_sent_price: null,
    last_sent_stock: null,
    zero_guard: true,
  },
  settings: listingSettingsOf({}),
  history: [],
  today: ADOPTED,
  maxStock: 20_000,
  currency: "TRY",
}
const stocked = { tracked: true, own: 129_950, selling: 129_950, sellable: 10 }

describe("the marketplace's list price on an adopted listing", () => {
  it("sends the kept list price beside the kept sale price on the adoption day", () => {
    const plan = planListing({ ...base, variant: stocked })
    expect(plan.ok && plan.values).toEqual({
      quantity: 10,
      salePrice: 129_950,
      listPrice: 149_900,
      currency: "TRY",
    })
    expect(plan.ok && plan.capped).toBeNull()
  })

  it("keeps it on the last day of the window, uncapped", () => {
    const plan = planListing({
      ...base,
      today: day(REFERENCE_DAYS - 1),
      listing: { ...base.listing, last_sent_price: 129_950, last_sent_stock: 10 },
      variant: stocked,
    })
    expect(plan.ok && plan.values.listPrice).toBe(149_900)
    expect(plan.ok && plan.capped).toBeNull()
  })

  it.each([REFERENCE_DAYS, REFERENCE_DAYS + 5])(
    "on day %i the kept list price is gone: the rule and the ten-day cap decide",
    (offset) => {
      const plan = planListing({
        ...base,
        today: day(offset),
        listing: { ...base.listing, last_sent_price: 129_950, last_sent_stock: 10 },
        history: [
          { day: day(offset - 1), min_price: 129_950, last_price: 129_950, prev_price: 129_950 },
        ],
        variant: stocked,
      })
      // The lowest of ten days is the sale price itself: no discount may be shown
      expect(plan.ok && plan.values).toMatchObject({ salePrice: 129_950, listPrice: 129_950 })
    }
  )

  it("drops to the rule and the cap once the sale price is another", () => {
    const plan = planListing({
      ...base,
      listing: { ...base.listing, price_override: { sale_price: 119_900 } },
      variant: stocked,
    })
    expect(plan.ok && plan.values).toMatchObject({ salePrice: 119_900, listPrice: 119_900 })
  })

  it("treats a pair without its day as expired", () => {
    const plan = planListing({
      ...base,
      listing: { ...base.listing, marketplace_prices: { sale: 129_950, list: 149_900 } },
      variant: stocked,
    })
    expect(plan.ok && plan.values).toMatchObject({ salePrice: 129_950, listPrice: 129_950 })
  })

  it("never sends a list price below the sale price", () => {
    const plan = planListing({
      ...base,
      listing: { ...base.listing, marketplace_prices: { ...pair, list: 99_900 } },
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

describe("the kept pair's days", () => {
  it.each([
    [0, REFERENCE_DAYS, "kept"],
    [REFERENCE_DAYS - 1, 1, "kept"],
    [REFERENCE_DAYS, 0, "expired"],
    [REFERENCE_DAYS + 3, 0, "expired"],
  ] as const)("day %i: %i days left, %s", (offset, left, fate) => {
    expect(keptDaysLeft(pair, day(offset))).toBe(left)
    expect(keptFate(pair, 129_950, day(offset))).toBe(fate)
    expect(keptListOf(pair, 129_950, day(offset))).toBe(fate === "kept" ? 149_900 : null)
  })

  it("says why a pair goes: a changed price, an unreadable or dayless pair", () => {
    expect(keptFate(pair, 120_000, ADOPTED)).toBe("price_changed")
    expect(keptFate(pair, null, ADOPTED)).toBe("price_changed")
    expect(keptFate({ sale: 129_950, list: 149_900 }, 129_950, ADOPTED)).toBe("expired")
    expect(keptFate({ ...pair, list: "200" }, 129_950, ADOPTED)).toBe("expired")
    expect(keptFate(null, 129_950, ADOPTED)).toBe("none")
  })
})

describe("writing the pair", () => {
  it("stamps the adoption day and keeps only a discount", () => {
    expect(keptPairFor(129_950, 149_900, ADOPTED)).toEqual(pair)
    expect(keptPairFor(129_950, 129_950, ADOPTED)).toBeNull()
    expect(keptPairFor(129_950, null, ADOPTED)).toBeNull()
    expect(keptPricesOf({ ...pair, extra: 1 })).toBeNull()
  })

  it("keeps no list price over ten times the sale price (review D5)", () => {
    expect(listPriceTooHigh(10_000, 100_000)).toBe(false)
    expect(listPriceTooHigh(10_000, 100_001)).toBe(true)
    expect(keptPairFor(10_000, 100_001, ADOPTED)).toBeNull()
    expect(keptPairFor(10_000, 100_000, ADOPTED)).toEqual({
      sale: 10_000,
      list: 100_000,
      adopted_on: ADOPTED,
    })
  })

  it("leaves the override exactly as dev reads it (review O1)", () => {
    expect(listingOverrideOf({ sale_price: 129_950 })).toEqual({ sale_price: 129_950 })
    // An unknown key still makes the strict override unreadable: the pair is never put there
    expect(listingOverrideOf({ sale_price: 129_950, marketplace_prices: pair })).toEqual({})
  })
})
