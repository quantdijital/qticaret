import { describe, expect, it } from "vitest"
import { residencyOf } from "./residency"

describe("residencyOf (docs/24 D1-6)", () => {
  it("reads the buyer's two answers off the order", () => {
    expect(
      residencyOf({
        qt_residency: {
          turkish_citizen: true,
          resident_in_turkey: false,
          declared_at: "2026-11-29T10:00:00.000Z",
        },
      })
    ).toEqual({ turkish_citizen: true, resident_in_turkey: false })
  })

  it("reads nothing from an order without one, or a malformed one", () => {
    expect(residencyOf(null)).toBeNull()
    expect(residencyOf({})).toBeNull()
    expect(residencyOf({ qt_residency: "yes" })).toBeNull()
    expect(residencyOf({ qt_residency: { turkish_citizen: true } })).toBeNull()
  })
})
