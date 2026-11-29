import { STALE_AFTER_MISSED_RUNS, missedRuns, ratesStale } from "../freshness"

// 2026-11-23 is a Monday; the job runs on weekdays at 13:00 UTC
const at = (iso: string) => new Date(iso)

describe("exchange rate freshness (security review M2)", () => {
  it("counts the weekday runs after the last success, never weekends", () => {
    const monday = at("2026-11-23T13:00:05Z")
    expect(missedRuns(monday, at("2026-11-23T20:00:00Z"))).toBe(0)
    expect(missedRuns(monday, at("2026-11-24T12:59:59Z"))).toBe(0)
    expect(missedRuns(monday, at("2026-11-24T13:00:00Z"))).toBe(1)
    expect(missedRuns(monday, at("2026-11-26T13:00:00Z"))).toBe(3)
    // Friday's success, then the weekend: Monday is the first missed run
    const friday = at("2026-11-27T13:00:05Z")
    expect(missedRuns(friday, at("2026-11-29T23:00:00Z"))).toBe(0)
    expect(missedRuns(friday, at("2026-12-01T13:00:00Z"))).toBe(2)
    expect(missedRuns(friday, at("2026-12-02T13:00:00Z"))).toBe(3)
    // A clock behind the last run counts none
    expect(missedRuns(friday, monday)).toBe(0)
  })

  it("stops sales after three weekday runs without a rate, or with none ever", () => {
    expect(STALE_AFTER_MISSED_RUNS).toBe(3)
    const monday = at("2026-11-23T13:00:05Z")
    expect(ratesStale(monday, at("2026-11-25T18:00:00Z"))).toBe(false)
    expect(ratesStale(monday.toISOString(), at("2026-11-26T13:00:01Z"))).toBe(true)
    expect(ratesStale(null, monday)).toBe(true)
  })
})
