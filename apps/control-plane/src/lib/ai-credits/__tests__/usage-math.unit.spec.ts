import {
  allowanceFor,
  balanceNowOf,
  spikeOf,
  usagePeriodOf,
  usedRatio,
  valued,
  wouldBeInvoice,
} from "../usage-math"

/** docs/23: the usage statement's month, margin and shares, apart from the reads. */
describe("usagePeriodOf", () => {
  // 2026-11-30 21:30 UTC is already 1 December in Istanbul (UTC+3)
  const lateNight = new Date("2026-11-30T21:30:00.000Z")

  it("takes the wallet's own month, Istanbul's, by default", () => {
    const period = usagePeriodOf(undefined, lateNight)
    expect(period).toEqual({
      period: "2026-12",
      from: new Date("2026-11-30T21:00:00.000Z"),
      to: new Date("2026-12-31T21:00:00.000Z"),
      current: true,
    })
  })

  it("bounds a month by its first instants at UTC+3, a year's turn included", () => {
    const december = usagePeriodOf("2025-12", lateNight)
    expect(december.from.toISOString()).toBe("2025-11-30T21:00:00.000Z")
    expect(december.to.toISOString()).toBe("2025-12-31T21:00:00.000Z")
    expect(december.current).toBe(false)
    const november = usagePeriodOf("2026-11", lateNight)
    // The window is [from, to): 21:00 UTC on the 30th is December's, not November's
    expect(november.to.toISOString()).toBe("2026-11-30T21:00:00.000Z")
  })

  it("reaches 24 months back and refuses the 25th and any month to come", () => {
    expect(usagePeriodOf("2024-12", lateNight).period).toBe("2024-12")
    expect(() => usagePeriodOf("2024-11", lateNight)).toThrow("cp.ai_usage_period_too_old")
    expect(() => usagePeriodOf("2027-01", lateNight)).toThrow("cp.ai_usage_period_future")
  })

  it("refuses what is not a month", () => {
    for (const asked of ["2026-13", "2026-00", "2026-1", "26-11", "2026-11-01", ""]) {
      expect(() => usagePeriodOf(asked, lateNight)).toThrow("cp.ai_usage_period_invalid")
    }
  })
})

describe("margin and shares", () => {
  it("values credits at the credit's price and takes the providers' cost off", () => {
    // 120 credits at 0.01 USD = 1.20 USD; 0.35 USD of cost leaves 0.85 USD
    expect(valued(120, 350_000, 10_000)).toEqual({
      sale_value_micros: 1_200_000,
      margin_micros: 850_000,
    })
    // A loss stays a loss: the cost is above what the credits sold for
    expect(valued(1, 50_000, 10_000).margin_micros).toBe(-40_000)
    expect(valued(0, 0, 10_000)).toEqual({ sale_value_micros: 0, margin_micros: 0 })
  })

  it("measures use against the month's grant, none without one", () => {
    expect(usedRatio(400, 500)).toBe(0.8)
    expect(usedRatio(1, 3)).toBe(0.3333)
    expect(usedRatio(600, 500)).toBe(1.2)
    expect(usedRatio(10, 0)).toBeNull()
  })

  it("takes the ledger's grant, else today's package grant for the current month only", () => {
    expect(allowanceFor(300, 500, true)).toBe(300)
    expect(allowanceFor(0, 500, true)).toBe(500)
    expect(allowanceFor(0, 500, false)).toBe(0)
    // An explicit 0 stays 0: no platform default is put in its place (not decided yet)
    expect(allowanceFor(0, 0, true)).toBe(0)
  })

  it("prices only the credits past the grant as an informational invoice", () => {
    expect(wouldBeInvoice(650, 500, 10_000)).toEqual({
      credits: 150,
      value_micros: 1_500_000,
      informational: true,
    })
    expect(wouldBeInvoice(200, 500, 10_000).credits).toBe(0)
  })

  it("flags a day over five times the 30 days' daily average, never without a past", () => {
    // 300 over 30 days: 10 a day; 51 is past 50
    expect(spikeOf(51, 300)).toEqual({ today: 51, daily_average_30d: 10, flagged: true })
    expect(spikeOf(50, 300).flagged).toBe(false)
    expect(spikeOf(1_000, 0).flagged).toBe(false)
  })
})

describe("balanceNowOf", () => {
  const now = new Date("2026-12-10T09:00:00.000Z")
  const wallet = {
    plan_balance: 40,
    plan_period: "2026-12",
    purchased_balance: 100,
    purchased_expires_at: new Date("2027-06-01T00:00:00.000Z"),
  }

  it("reads a current wallet as it is", () => {
    expect(balanceNowOf(wallet, 500, now)).toEqual({ plan: 40, purchased: 100, total: 140 })
  })

  it("gives a wallet whose month is behind the grant its next touch would", () => {
    expect(balanceNowOf({ ...wallet, plan_period: "2026-11" }, 500, now).plan).toBe(500)
    expect(balanceNowOf(undefined, 500, now)).toEqual({ plan: 500, purchased: 0, total: 500 })
  })

  it("counts no bought credit past its day", () => {
    const expired = { ...wallet, purchased_expires_at: new Date("2026-12-01T00:00:00.000Z") }
    expect(balanceNowOf(expired, 0, now)).toEqual({ plan: 40, purchased: 0, total: 40 })
    expect(balanceNowOf({ ...wallet, purchased_expires_at: null }, 0, now).purchased).toBe(100)
  })
})
