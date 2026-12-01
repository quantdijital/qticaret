import path from "node:path"
import { hydrateHero } from "../../../workflows/storefront/layout-hydrate-catalog"
import { layoutDocument } from "../layout"
import { HERO_SECOND_BUTTONS } from "../sections/hero"

// The contract's own file (`@qticaret/types`), through jest: the package is ESM for tsc here
const CONTRACT_FILE = path.resolve(
  __dirname,
  "../../../../../../packages/types/src/store/section-hero.ts"
)

const SHOP = { kind: "system", target: "shop", label: null }
const hero = (more: Record<string, unknown> = {}) => ({
  id: "kapak00001",
  type: "hero",
  links: [SHOP, SHOP],
  ...more,
})
const issues = (doc: Record<string, unknown>) =>
  layoutDocument.safeParse(doc).error?.issues.map((issue) => issue.message) ?? []

const parsed = (more: Record<string, unknown> = {}) => {
  const section = layoutDocument.parse({ home: [hero(more)] }).home[0]
  if (section?.type !== "hero") {
    throw new Error("no hero")
  }
  return section
}

const readers = {
  fill: (text: string | null) => text,
  link: () => ({ label: "Tümü", kind: "system" as const, target: "shop", path: null }),
  image: () => null,
}

describe("today's opening's second button", () => {
  it("mirrors the contract's steps", () => {
    const contract = jest.requireActual<Record<string, unknown>>(CONTRACT_FILE)

    expect(HERO_SECOND_BUTTONS).toEqual(contract["HERO_SECOND_BUTTONS"])
    expect(contract["HERO_SECOND_BUTTON_DEFAULT"]).toBe(HERO_SECOND_BUTTONS[0])
  })

  it("stays absent until written, so a saved opening prints as it did", () => {
    const section = parsed()

    expect(section).not.toHaveProperty("second_button")
    expect(hydrateHero(section, readers as never)).not.toHaveProperty("second_button")
  })

  it("takes each listed step and prints it", () => {
    for (const step of HERO_SECOND_BUTTONS) {
      const section = parsed({ second_button: step })

      expect(section).toMatchObject({ variant: "standard", second_button: step })
      expect(hydrateHero(section, readers as never)).toMatchObject({ second_button: step })
    }
  })

  it("refuses a step off its list, the full image's own included", () => {
    expect(issues({ home: [hero({ second_button: "play" })] })).toEqual([
      "storefront_layout.section_invalid",
    ])
    expect(issues({ home: [hero({ second_button: "loud" })] })).toEqual([
      "storefront_layout.section_invalid",
    ])
  })

  it("leaves the full image's own steps as they were", () => {
    expect(issues({ home: [hero({ variant: "full_image", second_button: "play" })] })).toEqual([])
    expect(issues({ home: [hero({ variant: "full_image", second_button: "hidden" })] })).toEqual([
      "storefront_layout.section_invalid",
    ])
  })
})
