import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { buttonForSavedLook } from "../appearance.js"
import type { ThemeButton } from "../appearance.js"

// The same cases the server's `upgrade` is held to (platform-settings appearance-section spec)
const CASES = JSON.parse(
  readFileSync(new URL("./saved-look-buttons.cases.json", import.meta.url), "utf8")
) as { brand_color: string; button: ThemeButton }[]

describe("buttonForSavedLook", () => {
  it.each(CASES)("gives $button buttons to a look saved with $brand_color", (look) => {
    expect(buttonForSavedLook(look.brand_color)).toBe(look.button)
  })
})
