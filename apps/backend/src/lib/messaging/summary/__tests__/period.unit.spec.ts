import {
  LATE_HOURS,
  dailyPeriod,
  duePeriods,
  kindsOf,
  periodFromKey,
  turkishHour,
  turkishWeekday,
  weeklyPeriod,
} from "../period"
import type { SummarySchedule } from "../period"

/** The summary e-mail's periods: Turkey's days (UTC+3), its hour, the late window. */

const at = (iso: string) => new Date(iso)

describe("Turkey's day and hour", () => {
  it("reads the hour and ISO weekday in Turkey", () => {
    // 2026-12-03 is a Thursday; 05:00 UTC is 08:00 in Turkey
    expect(turkishHour(at("2026-12-03T05:00:00Z"))).toBe(8)
    expect(turkishWeekday(at("2026-12-03T05:00:00Z"))).toBe(4)
    // 21:30 UTC on Sunday is already Monday in Turkey
    expect(turkishWeekday(at("2026-12-06T21:30:00Z"))).toBe(1)
    expect(turkishWeekday(at("2026-12-06T20:59:00Z"))).toBe(7)
  })
})

describe("dailyPeriod", () => {
  it("is yesterday in Turkey, set against the same weekday a week before", () => {
    const period = dailyPeriod(at("2026-12-03T05:00:00Z"))
    expect(period).toMatchObject({ kind: "daily", key: "2026-12-02", last: "2026-12-02" })
    expect(period.from.toISOString()).toBe("2026-12-01T21:00:00.000Z")
    expect(period.to.toISOString()).toBe("2026-12-02T21:00:00.000Z")
    expect(period.previousFrom.toISOString()).toBe("2026-11-24T21:00:00.000Z")
    expect(period.previousTo.toISOString()).toBe("2026-11-25T21:00:00.000Z")
    expect(period.days.map((day) => day.toISOString())).toEqual(["2026-12-01T21:00:00.000Z"])
  })

  it("turns over at Turkey's midnight (21:00 UTC), not UTC's", () => {
    expect(dailyPeriod(at("2026-12-02T20:59:59Z")).key).toBe("2026-12-01")
    expect(dailyPeriod(at("2026-12-02T21:00:00Z")).key).toBe("2026-12-02")
  })
})

describe("weeklyPeriod", () => {
  it("is the seven days before today against the seven before them", () => {
    // Monday 08:00 in Turkey
    const period = weeklyPeriod(at("2026-12-07T05:00:00Z"))
    expect(period).toMatchObject({ kind: "weekly", key: "2026-11-30", last: "2026-12-06" })
    expect(period.from.toISOString()).toBe("2026-11-29T21:00:00.000Z")
    expect(period.to.toISOString()).toBe("2026-12-06T21:00:00.000Z")
    expect(period.previousFrom.toISOString()).toBe("2026-11-22T21:00:00.000Z")
    expect(period.previousTo.toISOString()).toBe("2026-11-29T21:00:00.000Z")
    expect(period.days).toHaveLength(7)
    expect(period.days[6]?.toISOString()).toBe("2026-12-05T21:00:00.000Z")
  })
})

describe("periodFromKey", () => {
  it("gives back the period a key names", () => {
    expect(periodFromKey("daily", "2026-12-02")).toEqual(dailyPeriod(at("2026-12-03T05:00:00Z")))
    expect(periodFromKey("weekly", "2026-11-30")).toEqual(weeklyPeriod(at("2026-12-07T05:00:00Z")))
  })

  it("is null for a key that is no day", () => {
    expect(periodFromKey("daily", "nope")).toBeNull()
    expect(periodFromKey("daily", "2026-13-40")).toBeNull()
  })
})

describe("kindsOf", () => {
  it("maps each mode to what it sends", () => {
    expect(kindsOf("off")).toEqual([])
    expect(kindsOf("daily")).toEqual(["daily"])
    expect(kindsOf("weekly")).toEqual(["weekly"])
    expect(kindsOf("both")).toEqual(["daily", "weekly"])
  })
})

describe("duePeriods", () => {
  const schedule: SummarySchedule = { summary_mode: "both", summary_hour: 8, summary_weekday: 1 }
  const kinds = (now: string, over: Partial<SummarySchedule> = {}) =>
    duePeriods({ ...schedule, ...over }, at(now)).map((period) => `${period.kind}:${period.key}`)

  it("sends both on the weekly day from the hour on", () => {
    expect(kinds("2026-12-07T05:00:00Z")).toEqual(["daily:2026-12-06", "weekly:2026-11-30"])
  })

  it("sends the weekly one on its day only", () => {
    expect(kinds("2026-12-03T05:00:00Z")).toEqual(["daily:2026-12-02"])
    expect(kinds("2026-12-03T05:00:00Z", { summary_weekday: 4 })).toEqual([
      "daily:2026-12-02",
      "weekly:2026-11-26",
    ])
  })

  it("is nothing before the hour", () => {
    expect(kinds("2026-12-07T04:59:00Z")).toEqual([])
  })

  it(`still sends late, up to ${String(LATE_HOURS)} hours after the hour, never after`, () => {
    expect(LATE_HOURS).toBe(4)
    // 11:59 in Turkey: a worker down at eight still sends
    expect(kinds("2026-12-07T08:59:00Z")).toEqual(["daily:2026-12-06", "weekly:2026-11-30"])
    // 12:00: too late, the period is skipped rather than sent in the evening
    expect(kinds("2026-12-07T09:00:00Z")).toEqual([])
  })

  it("does not reach past midnight for a late hour", () => {
    // Hour 22: due 22:00–23:59, not 00:30 the next day
    expect(kinds("2026-12-07T19:30:00Z", { summary_hour: 22 })).toEqual([
      "daily:2026-12-06",
      "weekly:2026-11-30",
    ])
    expect(kinds("2026-12-07T21:30:00Z", { summary_hour: 22 })).toEqual([])
  })

  it("is nothing while off", () => {
    expect(kinds("2026-12-07T05:00:00Z", { summary_mode: "off" })).toEqual([])
  })
})
