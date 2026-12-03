import { listingSettingsOf } from "../listing-settings"
import { awaitsFirstStock, planListing } from "../stock-plan"
import type { PlanInput } from "../stock-plan"
import { STOCK_STATUSES } from "../stock-price"

/**
 * PR #683 review C2: a listing the product import adopted is live on the
 * marketplace with the seller's stock; no 0 goes to it before a stock of
 * ours went once or the shop chose (`zero_guard` lifted).
 */

const base: Omit<PlanInput, "variant"> = {
  listing: {
    status: "active",
    price_override: { sale_price: 24_990 },
    last_sent_price: null,
    last_sent_stock: null,
    zero_guard: true,
  },
  settings: listingSettingsOf({}),
  history: [],
  today: "2026-12-20",
  maxStock: 20_000,
  currency: "TRY",
}
const empty = { tracked: true, own: 24_990, selling: 24_990, sellable: 0 }

describe("an adopted listing's first stock", () => {
  it("sends no 0 to an adopted listing that never took a stock of ours", () => {
    expect(planListing({ ...base, variant: empty })).toEqual({ ok: false, issue: null })
  })

  it("sends a stock above 0, after which a 0 goes like any other", () => {
    const first = planListing({ ...base, variant: { ...empty, sellable: 3 } })
    expect(first.ok && first.values.quantity).toBe(3)
    const later = planListing({
      ...base,
      listing: { ...base.listing, last_sent_stock: 3, last_sent_price: 24_990 },
      variant: empty,
    })
    expect(later.ok && later.values.quantity).toBe(0)
  })

  it("sends the 0 once the shop chose (the guard lifted)", () => {
    const chosen = planListing({
      ...base,
      listing: { ...base.listing, zero_guard: false },
      variant: empty,
    })
    expect(chosen.ok && chosen.values.quantity).toBe(0)
  })

  it("sends the shop's own zeroing pause", () => {
    const paused = planListing({ ...base, variant: { ...empty, sellable: 4 }, zero: true })
    expect(paused.ok && paused.values.quantity).toBe(0)
  })

  it("sends no 0 when the variant is gone or the listing paused before a first stock", () => {
    const sent = { ...base.listing, last_sent_price: 24_990 }
    expect(planListing({ ...base, listing: sent, variant: undefined }).ok).toBe(false)
    expect(
      planListing({ ...base, listing: { ...sent, status: "paused" }, variant: empty }).ok
    ).toBe(false)
    // An ordinary listing (not adopted) still gets its 0
    const ours = planListing({
      ...base,
      listing: { ...sent, zero_guard: false },
      variant: undefined,
    })
    expect(ours.ok && ours.values.quantity).toBe(0)
  })

  it("reads the guard from the listing's columns", () => {
    expect(awaitsFirstStock({ listing: base.listing })).toBe(true)
    expect(awaitsFirstStock({ listing: { ...base.listing, last_sent_stock: 0 } })).toBe(false)
    expect(awaitsFirstStock({ listing: { ...base.listing, zero_guard: null } })).toBe(false)
    expect(awaitsFirstStock({ listing: base.listing, zero: true })).toBe(false)
  })

  it("never plans a held (draft) listing: the run reads only the statuses that take stock", () => {
    expect(STOCK_STATUSES).not.toContain("draft")
  })
})
