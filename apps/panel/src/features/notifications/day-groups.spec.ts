import { describe, expect, it } from "vitest"
import { dayOf, groupByDay } from "./day-groups"

const at = (created_at: string, id: string) => ({ id, created_at })

describe("groupByDay", () => {
  // 12 Dec 2026, 10:00 in Turkey (UTC+3)
  const now = new Date("2026-12-12T07:00:00.000Z")

  it("puts today and yesterday first, then each earlier day by date, newest first", () => {
    const groups = groupByDay(
      [
        at("2026-12-12T06:30:00.000Z", "a"),
        at("2026-12-11T20:00:00.000Z", "b"),
        at("2026-12-10T09:00:00.000Z", "c"),
        at("2026-12-11T08:00:00.000Z", "d"),
      ],
      now
    )
    expect(groups.map((group) => group.label)).toEqual([
      "today",
      "yesterday",
      { date: "2026-12-10T09:00:00.000Z" },
    ])
    expect(groups[1]?.items.map((item) => item.id)).toEqual(["b", "d"])
  })

  it("reads the day in Turkey, not in UTC", () => {
    // 22:30 UTC on the 11th is 01:30 on the 12th in Turkey
    expect(dayOf("2026-12-11T22:30:00.000Z")).toBe("2026-12-12")
    expect(groupByDay([at("2026-12-11T22:30:00.000Z", "x")], now)[0]?.label).toBe("today")
  })

  it("draws nothing for no alerts", () => {
    expect(groupByDay([], now)).toEqual([])
  })
})
