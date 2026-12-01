import {
  dayBefore,
  historyAfterSend,
  listPriceOf,
  referencePrice,
  turkeyDay,
} from "../price-reference"
import { listingSettingsOf } from "../listing-settings"
import { planListing } from "../stock-plan"

const today = "2026-12-20"
const row = (day: string, min: number, last = min, prev: number | null = null) => ({
  day,
  min_price: min,
  last_price: last,
  prev_price: prev,
})

describe("days", () => {
  it("are Turkey's", () => {
    expect(turkeyDay(new Date("2026-12-19T21:30:00Z"))).toBe("2026-12-20")
    expect(turkeyDay(new Date("2026-12-19T20:59:00Z"))).toBe("2026-12-19")
    expect(dayBefore("2026-12-01", 10)).toBe("2026-11-21")
  })
})

describe("referencePrice", () => {
  it("is the lowest over the ten days before today, the carried price counted", () => {
    const rows = [row("2026-12-12", 9_000, 9_500, 10_000), row("2026-12-18", 9_500, 9_500, 9_500)]
    expect(referencePrice(rows, today, 9_500)).toBe(9_000)
  })

  it("counts today's lower send, not the sale going now (O4)", () => {
    const rows = [row(today, 7_000, 7_000, 10_000)]
    // The discount itself is no earlier price: what stood before it counts
    expect(referencePrice(rows, today, 7_000, 7_000)).toBe(10_000)
    // 70 ₺ stood this morning: an evening "sale" at 90 ₺ cannot show 100 ₺ struck
    expect(referencePrice(rows, today, 7_000, 9_000)).toBe(7_000)
  })

  it("leaves out days before the window", () => {
    const rows = [row("2026-12-09", 5_000, 10_000, null), row("2026-12-15", 10_000, 10_000, 10_000)]
    expect(referencePrice(rows, today, 10_000)).toBe(10_000)
  })

  it("is the last sent price when nothing was sent in the window, null before any send", () => {
    expect(referencePrice([], today, 12_000)).toBe(12_000)
    expect(referencePrice([], today, null)).toBeNull()
  })
})

describe("listPriceOf", () => {
  it("shows no discount without a history", () => {
    expect(listPriceOf({ sale: 8_000, desiredList: 10_000, reference: null, today })).toEqual({
      list: 8_000,
      capped: true,
    })
  })

  it("caps the struck-through price to the ten-day lowest", () => {
    expect(listPriceOf({ sale: 8_000, desiredList: 12_000, reference: 10_000, today })).toEqual({
      list: 10_000,
      capped: true,
    })
    expect(listPriceOf({ sale: 8_000, desiredList: 9_000, reference: 10_000, today })).toEqual({
      list: 9_000,
      capped: false,
    })
  })

  it("never goes below the sale price, and is not capped before the rule's day", () => {
    expect(listPriceOf({ sale: 8_000, desiredList: 8_000, reference: 7_000, today })).toEqual({
      list: 8_000,
      capped: false,
    })
    expect(
      listPriceOf({ sale: 8_000, desiredList: 12_000, reference: 7_000, today: "2026-06-30" })
    ).toEqual({ list: 12_000, capped: false })
  })
})

describe("historyAfterSend", () => {
  it("opens today's row with what stood before, then keeps its lowest and last", () => {
    const first = historyAfterSend(undefined, today, 9_000, 10_000)
    expect(first).toEqual(row(today, 9_000, 9_000, 10_000))
    expect(historyAfterSend(first, today, 9_500, 9_000)).toEqual(row(today, 9_000, 9_500, 10_000))
  })
})

describe("planListing", () => {
  const base = {
    listing: { status: "active", price_override: null, last_sent_price: 13_890 },
    settings: listingSettingsOf({ price_percent: 15, price_rounding: "x90", stock_buffer: 1 }),
    history: [] as ReturnType<typeof row>[],
    today,
    maxStock: 20_000,
    currency: "TRY",
  }
  const variant = { tracked: true, own: 12_000, selling: 12_000, sellable: 5 }

  it("prices through the rule and holds the buffer back", () => {
    const plan = planListing({ ...base, variant })
    expect(plan.ok && plan.values).toEqual({
      quantity: 4,
      salePrice: 13_890,
      listPrice: 13_890,
      currency: "TRY",
    })
  })

  it("shows a sale against the channel's ten-day lowest, capped and told", () => {
    const plan = planListing({
      ...base,
      variant: { ...variant, selling: 9_000 },
      history: [row("2026-12-15", 12_990, 12_990, 13_890)],
    })
    expect(plan.ok && plan.values.salePrice).toBe(10_390)
    expect(plan.ok && plan.values.listPrice).toBe(12_990)
    expect(plan.ok && plan.capped).toEqual({ desired: 13_890, reference: 12_990 })
  })

  it("sends 0 at the last price for a gone listing; nothing for one never sent", () => {
    const gone = planListing({ ...base, variant: undefined })
    expect(gone.ok && gone.values.quantity).toBe(0)
    const never = planListing({
      ...base,
      listing: { ...base.listing, last_sent_price: null },
      variant: undefined,
    })
    expect(never).toEqual({ ok: false, issue: null })
  })

  it("sends 0 at the last price to a listing a problem now stops, and tells it (O2)", () => {
    const noPrice = planListing({ ...base, variant: { ...variant, own: null, selling: null } })
    expect(noPrice.ok && noPrice.values).toEqual({
      quantity: 0,
      salePrice: 13_890,
      listPrice: 13_890,
      currency: "TRY",
    })
    expect(noPrice.ok && noPrice.issue?.code).toBe("no_try_price")
    const untracked = planListing({ ...base, variant: { ...variant, tracked: false } })
    expect(untracked.ok && untracked.values.quantity).toBe(0)
    expect(untracked.ok && untracked.issue?.code).toBe("inventory_untracked")
    const outOfRange = planListing({
      ...base,
      listing: { ...base.listing, price_override: { price_fixed: -1_000_000 } },
      variant,
    })
    expect(outOfRange.ok && outOfRange.issue?.code).toBe("price_out_of_range")
    expect(outOfRange.ok && outOfRange.values.quantity).toBe(0)
  })

  it("only tells a problem on a listing never sent (no price to send its 0 at)", () => {
    const never = { ...base.listing, last_sent_price: null }
    const plan = planListing({ ...base, listing: never, variant: { ...variant, tracked: false } })
    expect(!plan.ok && plan.issue?.code).toBe("inventory_untracked")
  })

  it("zeroes every line when asked, a problem one too (O2)", () => {
    const zero = planListing({ ...base, variant, zero: true })
    expect(zero.ok && zero.values.quantity).toBe(0)
    expect(zero.ok && zero.issue).toBeUndefined()
    const troubled = planListing({
      ...base,
      variant: { ...variant, own: null, selling: null },
      zero: true,
    })
    expect(troubled.ok && troubled.values).toMatchObject({ quantity: 0, salePrice: 13_890 })
  })

  it("takes the listing's fixed sale price over any rule", () => {
    const plan = planListing({
      ...base,
      listing: { ...base.listing, price_override: { sale_price: 9_999 } },
      variant,
    })
    expect(plan.ok && plan.values.salePrice).toBe(9_999)
  })
})
