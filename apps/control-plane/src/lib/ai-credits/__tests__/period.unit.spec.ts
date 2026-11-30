import {
  addMonths,
  comparesAt,
  istanbulMonth,
  istanbulMonthStart,
  nextMonthStart,
  splitCharge,
  spentOn,
} from "../period"

describe("AI credits' calendar (adr/0085 K5, K6, K7)", () => {
  it("starts the Istanbul month at 00:00 UTC+3, whatever the UTC day says", () => {
    const december = new Date("2026-11-30T21:00:00Z")
    // 21:30 UTC on the last UTC day of November is 00:30 on 1 December in Istanbul
    expect(istanbulMonthStart(new Date("2026-11-30T21:30:00Z"))).toEqual(december)
    expect(istanbulMonthStart(new Date("2026-12-01T00:30:00+03:00"))).toEqual(december)
    expect(istanbulMonthStart(new Date("2026-11-30T20:59:59.999Z"))).toEqual(
      new Date("2026-10-31T21:00:00Z")
    )
    // The year's turn
    expect(istanbulMonthStart(new Date("2026-12-31T21:30:00Z"))).toEqual(
      new Date("2026-12-31T21:00:00Z")
    )
  })

  it("reads the month in Istanbul: 21:00 UTC on the last day is already the next month", () => {
    expect(istanbulMonth(new Date("2026-11-30T20:59:59.999Z"))).toBe("2026-11")
    expect(istanbulMonth(new Date("2026-11-30T21:00:00.000Z"))).toBe("2026-12")
    expect(istanbulMonth(new Date("2026-12-31T21:00:00.000Z"))).toBe("2027-01")
  })

  it("renews on the first day of the next month, over a year's end", () => {
    expect(nextMonthStart("2026-11")).toBe("2026-12-01")
    expect(nextMonthStart("2026-12")).toBe("2027-01-01")
    expect(nextMonthStart("2027-01")).toBe("2027-02-01")
    expect(() => nextMonthStart("2026-1")).toThrow("not a month")
  })

  it("adds calendar months, a day past a shorter month's end clamped to its last", () => {
    expect(addMonths(new Date("2026-11-25T10:00:00.000Z"), 12).toISOString()).toBe(
      "2027-11-25T10:00:00.000Z"
    )
    expect(addMonths(new Date("2026-01-31T10:00:00.000Z"), 1).toISOString()).toBe(
      "2026-02-28T10:00:00.000Z"
    )
    expect(addMonths(new Date("2028-02-29T00:00:00.000Z"), 12).toISOString()).toBe(
      "2029-02-28T00:00:00.000Z"
    )
  })

  it("takes the month's grant first, then the bought credits", () => {
    expect(splitCharge(10, 3)).toEqual({ plan: 3, purchased: 0 })
    expect(splitCharge(3, 3)).toEqual({ plan: 3, purchased: 0 })
    expect(splitCharge(1, 3)).toEqual({ plan: 1, purchased: 2 })
    expect(splitCharge(0, 40)).toEqual({ plan: 0, purchased: 40 })
    expect(splitCharge(-1, 2)).toEqual({ plan: 0, purchased: 2 })
  })

  it("counts the day's spend on its own day and keeps a later day's (a clock behind never resets it)", () => {
    expect(spentOn(12, "2026-11-25", "2026-11-25")).toBe(12)
    expect(spentOn(12, "2026-11-24", "2026-11-25")).toBe(0)
    expect(spentOn(12, "2026-11-26", "2026-11-25")).toBe(12)
    expect(spentOn(0, null, "2026-11-25")).toBe(0)
  })

  it("compares ledger and wallet on the first run of each hour only", () => {
    expect(comparesAt(new Date("2026-11-25T10:00:03.000Z"))).toBe(true)
    expect(comparesAt(new Date("2026-11-25T10:09:59.999Z"))).toBe(true)
    expect(comparesAt(new Date("2026-11-25T10:10:00.000Z"))).toBe(false)
    expect(comparesAt(new Date("2026-11-25T10:50:00.000Z"))).toBe(false)
  })
})
