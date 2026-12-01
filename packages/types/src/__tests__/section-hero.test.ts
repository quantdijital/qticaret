import { describe, expect, it } from "vitest"
import {
  HERO_SECOND_BUTTONS,
  HERO_SECOND_BUTTON_DEFAULT,
  heroSecondButtonOf,
} from "../store/section-hero.js"

describe("the standard opening's second button", () => {
  it("lists hidden and quiet; hidden by default, today's look", () => {
    expect(HERO_SECOND_BUTTONS).toEqual(["hidden", "quiet"])
    expect(HERO_SECOND_BUTTON_DEFAULT).toBe("hidden")
    expect(HERO_SECOND_BUTTONS[0]).toBe(HERO_SECOND_BUTTON_DEFAULT)
  })

  it("reads a step on the list as itself, anything else as hidden", () => {
    expect(heroSecondButtonOf("quiet")).toBe("quiet")
    expect(heroSecondButtonOf("hidden")).toBe("hidden")
    expect(heroSecondButtonOf(undefined)).toBe("hidden")
    // The full image's own step is not the standard opening's
    expect(heroSecondButtonOf("play")).toBe("hidden")
  })
})
