import { describe, expect, it } from "vitest"
import { formatEstimate } from "./format"

describe("formatEstimate", () => {
  it("shows a small estimate to its first figures and none as a dash", () => {
    expect(formatEstimate({ USD: 4_200 })).toMatch(/0,0042/)
    expect(formatEstimate({ USD: 1_250_000 })).toMatch(/1,25/)
    expect(formatEstimate({})).toBe("—")
  })
})
