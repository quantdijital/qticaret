import { randomBytes } from "node:crypto"
import {
  NO_METRIC,
  distinctEstimate,
  engagementOf,
  metricKeyOf,
  rateOf,
  recentMonths,
} from "../estimate"
import { MARK_SLOTS, slotOf } from "../token"

describe("distinct opens and clicks, estimated (docs/27 M5)", () => {
  it("is near exact for few marks and corrects for shared slots", () => {
    expect(distinctEstimate(0)).toBe(0)
    expect(distinctEstimate(-3)).toBe(0)
    expect(distinctEstimate(10)).toBe(10)
    expect(distinctEstimate(MARK_SLOTS / 2)).toBe(Math.round(MARK_SLOTS * Math.LN2))
    expect(distinctEstimate(MARK_SLOTS)).toBe(MARK_SLOTS)
  })

  it("estimates 20,000 random messages within 2%", () => {
    const marked = new Set<number>()
    for (let index = 0; index < 20_000; index += 1) {
      marked.add(slotOf(randomBytes(12).toString("base64url")))
    }
    const estimate = distinctEstimate(marked.size)
    expect(Math.abs(estimate - 20_000) / 20_000).toBeLessThan(0.02)
  })
})

describe("counters merged into rates", () => {
  const row = (over: Partial<typeof NO_METRIC>) => ({ ...NO_METRIC, ...over })

  it("sums the counters of an automation's months and divides by what was delivered", () => {
    const merged = engagementOf(
      [
        row({ sent: 100, opens: 70, clicks: 12, open_marks: 40, click_marks: 10 }),
        row({ sent: 50, opens: 20, clicks: 3, open_marks: 10, click_marks: 2 }),
      ],
      10
    )
    expect(merged).toEqual({
      sent: 150,
      delivered: 140,
      opened: 50,
      clicked: 12,
      opens: 90,
      clicks: 15,
      open_rate: rateOf(50, 140),
      click_rate: rateOf(12, 140),
      click_to_open: rateOf(12, 50),
    })
  })

  it("never shows more opened than sent, nor a rate past 100%", () => {
    const merged = engagementOf([row({ sent: 5, open_marks: 9, click_marks: 7 })], null)
    expect(merged.opened).toBe(5)
    expect(merged.clicked).toBe(5)
    expect(merged.delivered).toBeNull()
    expect(merged.open_rate).toBe(1)
  })

  it("has no rates when nothing was sent", () => {
    const merged = engagementOf([], 0)
    expect(merged.open_rate).toBeNull()
    expect(merged.click_to_open).toBeNull()
    expect(rateOf(1, 0)).toBeNull()
  })
})

describe("which counter a message adds to", () => {
  const now = new Date("2026-11-30T23:59:00Z")

  it("is the campaign's for a campaign, else the template's month", () => {
    expect(metricKeyOf("marketing.campaign", "camp_01ABC", now)).toBe("campaign:camp_01ABC")
    expect(metricKeyOf("cart.reminder", "x", now)).toBe("template:cart.reminder:2026-11")
    expect(metricKeyOf("marketing.campaign", "../bad", now)).toBe(
      "template:marketing.campaign:2026-11"
    )
  })

  it("lists the report's months back across a year", () => {
    expect(recentMonths(new Date("2026-01-15T00:00:00Z"), 3)).toEqual([
      "2026-01",
      "2025-12",
      "2025-11",
    ])
  })
})
