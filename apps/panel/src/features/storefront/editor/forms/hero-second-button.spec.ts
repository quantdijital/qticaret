import { describe, expect, it } from "vitest"
import type { HeroSection } from "@/features/storefront/api/layout"
import en from "@/locales/en.json"
import tr from "@/locales/tr.json"
import { newHomeSection } from "../../layout/sections"
import { switchVariant } from "../../layout/variants"
import { contentFields } from "./content-registry"

const SHOP = { kind: "system", target: "shop", label: null } as const
const opening = (more: Partial<HeroSection> = {}) =>
  ({ ...newHomeSection("hero", "kapak00001"), ...more }) as HeroSection
const keys = (section: HeroSection) => contentFields(section).map((field) => field.key)

describe("today's opening's second button in the editor", () => {
  it("starts unset: a new opening draws its first button alone, as before", () => {
    expect(opening()).not.toHaveProperty("second_button")
  })

  it("is found only while the opening has a second button", () => {
    expect(keys(opening({ links: [SHOP] }))).not.toContain("second_button")
    const field = contentFields(opening({ links: [SHOP, SHOP] })).find(
      (each) => each.key === "second_button"
    )
    expect(field).toMatchObject({
      group: "buttons",
      options: [
        "storefront.editor.hero.secondButton.hidden",
        "storefront.editor.hero.secondButton.quiet",
      ],
    })
  })

  it("is dropped on a switch, the full image starting its own step", () => {
    const quiet = opening({ second_button: "quiet" })

    const full = switchVariant(quiet, "full_image")
    expect(full).toMatchObject({ variant: "full_image", second_button: "quiet" })
    const back = switchVariant({ ...full, second_button: "play" } as HeroSection, "standard")
    expect(back).not.toHaveProperty("second_button")
  })

  it("has the same words in both languages", () => {
    const words = (dict: typeof tr) => Object.keys(dict.storefront.editor.hero.secondButton)
    expect(words(en)).toEqual(words(tr))
  })
})
