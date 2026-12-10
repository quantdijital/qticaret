import {
  customRangeProblem,
  daysOf,
  earliestUsageDay,
  usageReportOf,
  usageWindowOf,
} from "../usage-report"

// 2026-12-03 15:00 in Turkey
const NOW = new Date("2026-12-03T12:00:00.000Z")

describe("usageWindowOf: Turkey's days", () => {
  it("reads this month from the 1st to today, its instants at Turkey's midnight", () => {
    const window = usageWindowOf("this_month", NOW)
    expect([window.from, window.to]).toEqual(["2026-12-01", "2026-12-03"])
    expect(window.start.toISOString()).toBe("2026-11-30T21:00:00.000Z")
    expect(window.end.toISOString()).toBe("2026-12-03T21:00:00.000Z")
  })

  it("starts the new month at Turkey's midnight, three hours before UTC's", () => {
    // 2026-11-30 22:30 UTC is already 1 December in Turkey
    const window = usageWindowOf("this_month", new Date("2026-11-30T22:30:00.000Z"))
    expect([window.from, window.to]).toEqual(["2026-12-01", "2026-12-01"])
  })

  it("reads last month whole, across a year's end too", () => {
    expect(usageWindowOf("last_month", NOW)).toMatchObject({
      from: "2026-11-01",
      to: "2026-11-30",
    })
    const january = usageWindowOf("last_month", new Date("2027-01-10T09:00:00.000Z"))
    expect([january.from, january.to]).toEqual(["2026-12-01", "2026-12-31"])
    expect(january.end.toISOString()).toBe("2026-12-31T21:00:00.000Z")
  })

  it("reads the last 7 days as today and the six before it", () => {
    const window = usageWindowOf("last_7_days", NOW)
    expect([window.from, window.to]).toEqual(["2026-11-27", "2026-12-03"])
    expect(daysOf(window)).toHaveLength(7)
  })

  it("takes a custom range as given, and reads one without its days as this month", () => {
    const custom = usageWindowOf("custom", NOW, { from: "2026-02-27", to: "2026-03-02" })
    expect([custom.period, custom.from, custom.to]).toEqual(["custom", "2026-02-27", "2026-03-02"])
    expect(daysOf(custom)).toEqual(["2026-02-27", "2026-02-28", "2026-03-01", "2026-03-02"])
    expect(usageWindowOf("custom", NOW).period).toBe("this_month")
  })
})

describe("customRangeProblem: at most twelve months back, never past today", () => {
  it("reaches back to the 1st of the month twelve months ago", () => {
    expect(earliestUsageDay(NOW)).toBe("2025-12-01")
    expect(customRangeProblem("2025-12-01", "2026-12-03", NOW)).toBeNull()
    expect(customRangeProblem("2025-11-30", "2026-01-01", NOW)).toBe("ai.usage_range_too_old")
  })

  it("refuses a start after its end, an end after today and a day that does not exist", () => {
    expect(customRangeProblem("2026-11-10", "2026-11-01", NOW)).toBe("ai.usage_range_invalid")
    expect(customRangeProblem("2026-11-10", "2026-12-04", NOW)).toBe("ai.usage_range_invalid")
    expect(customRangeProblem("2026-02-30", "2026-03-01", NOW)).toBe("ai.usage_range_invalid")
    expect(customRangeProblem("2026-1-1", "2026-03-01", NOW)).toBe("ai.usage_range_invalid")
  })
})

describe("usageReportOf", () => {
  const window = { period: "last_7_days" as const, from: "2026-11-27", to: "2026-12-03" }

  it("gives zeros and every day when nothing was asked", () => {
    const report = usageReportOf(window, { tasks: [], requesters: [], days: [] })
    expect(report.totals).toEqual({ calls: 0, succeeded: 0, refused: 0, failed: 0, credits: 0 })
    expect([report.tasks, report.requesters]).toEqual([[], []])
    expect(report.days).toHaveLength(7)
    expect(report.days.every((day) => day.calls === 0 && day.credits === 0)).toBe(true)
  })

  it("adds credits on the platform path only and tokens on the own key only", () => {
    const report = usageReportOf(window, {
      tasks: [
        {
          task: "product_description",
          status: "succeeded",
          funding: "platform_credit",
          count: "4",
          credits: "8",
          input_tokens: 900,
          output_tokens: 300,
        },
        {
          task: "product_description",
          status: "refused",
          funding: "platform_credit",
          count: 1,
          credits: 2,
        },
        {
          task: "product_description",
          status: "succeeded",
          funding: "own_key",
          count: 2,
          // An own-key row never carries credits; one that did is not counted
          credits: 5,
          input_tokens: "100",
          output_tokens: "50",
          images: 0,
        },
        { task: "seo_title", status: "timeout", funding: "own_key", count: 1, credits: null },
        // A row of before adr/0085 reads as the own key
        { task: "seo_title", status: "succeeded", funding: null, count: 3 },
      ],
      requesters: [],
      days: [],
    })
    expect(report.totals).toEqual({ calls: 11, succeeded: 9, refused: 1, failed: 1, credits: 10 })
    expect(report.funding.platform_credit).toEqual({
      calls: 5,
      credits: 10,
      input_tokens: 0,
      output_tokens: 0,
    })
    expect(report.funding.own_key).toEqual({
      calls: 6,
      credits: 0,
      input_tokens: 100,
      output_tokens: 50,
    })
    expect(report.tasks[0]).toEqual({
      id: "product_description",
      calls: 7,
      succeeded: 6,
      refused: 1,
      failed: 0,
      credits: 10,
      own_key_calls: 2,
      input_tokens: 100,
      output_tokens: 50,
      images: 0,
    })
    expect(report.tasks.map((line) => line.id)).toEqual(["product_description", "seo_title"])
  })

  it("groups requesters by who asked, the dearest first, and fills the days it counted", () => {
    const report = usageReportOf(window, {
      tasks: [],
      requesters: [
        { requested_by: "user_a", funding: "platform_credit", count: 2, credits: 4 },
        { requested_by: "user_a", funding: "own_key", count: 3, credits: 0 },
        { requested_by: null, funding: "platform_credit", count: 10, credits: 20 },
        { requested_by: "vitrin", funding: "own_key", count: 7 },
        { requested_by: "user_b", funding: "platform_credit", count: 1, credits: 4 },
      ],
      days: [
        { day: "2026-11-28", count: 3, credits: "6" },
        { day: "2026-12-03", count: "1", credits: 0 },
      ],
    })
    expect(report.requesters).toEqual([
      { id: null, calls: 10, credits: 20 },
      { id: "user_a", calls: 5, credits: 4 },
      { id: "user_b", calls: 1, credits: 4 },
      { id: "vitrin", calls: 7, credits: 0 },
    ])
    expect(report.days.filter((day) => day.calls > 0)).toEqual([
      { day: "2026-11-28", calls: 3, credits: 6 },
      { day: "2026-12-03", calls: 1, credits: 0 },
    ])
    expect(report.days[0]?.day).toBe("2026-11-27")
  })
})
