import { describe, expect, it } from "vitest"
import { barStyleFor, luminance } from "./system-bars"

describe("status bar style", () => {
  it("measures black and white at the ends of the scale", () => {
    expect(luminance([0, 0, 0])).toBe(0)
    expect(luminance([255, 255, 255])).toBeCloseTo(1)
  })

  it("draws light icons on the dark sign-in strip and dark icons on a light top bar", () => {
    // The platform's menu colour (navy) and the card's near-white
    expect(barStyleFor([21, 25, 37])).toBe("dark")
    expect(barStyleFor([255, 255, 255])).toBe("light")
    expect(barStyleFor([243, 245, 250])).toBe("light")
  })

  it("keeps a mid-tone brand colour readable", () => {
    // A saturated blue reads better with white icons, a pale yellow with black
    expect(barStyleFor([37, 99, 235])).toBe("dark")
    expect(barStyleFor([250, 204, 21])).toBe("light")
  })
})
