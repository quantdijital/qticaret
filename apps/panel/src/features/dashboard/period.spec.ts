import { describe, expect, it } from "vitest"
import { DEFAULT_PERIOD, dashboardSearchSchema, defaultPeriodFor } from "./period"

describe("the dashboard's period", () => {
  it("shows today on a phone and the last 30 days elsewhere while none is chosen", () => {
    expect(defaultPeriodFor(true)).toBe("today")
    expect(defaultPeriodFor(false)).toBe(DEFAULT_PERIOD)
    expect(DEFAULT_PERIOD).toBe("30d")
  })

  it("keeps a chosen period from the address and drops an unknown one", () => {
    expect(dashboardSearchSchema.parse({ period: "7d" })).toEqual({ period: "7d" })
    expect(dashboardSearchSchema.parse({ period: "year" })).toEqual({ period: undefined })
  })
})
