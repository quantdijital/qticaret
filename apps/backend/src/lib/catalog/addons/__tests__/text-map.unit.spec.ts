import type { StoredAddon } from "../schema"
import { AddonTextsInput, addonTextMapOf, addonsInLanguage, storedAddonTextMap } from "../text-map"

const ADDONS: StoredAddon[] = [
  {
    id: "engrave",
    kind: "text",
    label: "Kazıma",
    help: "En fazla 20 harf",
    required: false,
    max_quantity: null,
    non_withdrawable: true,
    price: 150,
    text: { max_length: 20, charset: "letters_digits" },
  },
  {
    id: "box",
    kind: "choice",
    label: "Kutu",
    help: null,
    required: false,
    max_quantity: 1,
    non_withdrawable: false,
    choices: [
      { id: "wood", label: "Ahşap", price: 200 },
      { id: "card", label: "Karton", price: 0 },
    ],
  },
]

describe("add-on texts per language (adr/0089 C4 part 2)", () => {
  it("serves the language's texts, null where missing, prices always the source's", () => {
    const { addons, complete } = addonsInLanguage(ADDONS, {
      engrave: { label: "Engraving", help: "Up to 20 letters" },
      box: { label: "Box", choices: { wood: "Wooden" } },
    })
    expect(complete).toBe(false)
    expect(addons[0]).toMatchObject({ label: "Engraving", help: "Up to 20 letters", price: 150 })
    expect(addons[1]?.choices).toEqual([
      { id: "wood", label: "Wooden", price: 200 },
      { id: "card", label: null, price: 0 },
    ])
  })

  it("never shows a Turkish text under another language", () => {
    const { addons, complete } = addonsInLanguage(ADDONS, {})
    expect(complete).toBe(false)
    const texts = JSON.stringify(addons)
    for (const turkish of ["Kazıma", "En fazla", "Kutu", "Ahşap", "Karton"]) {
      expect(texts).not.toContain(turkish)
    }
  })

  it("is complete with every label, help and choice label", () => {
    const map = {
      engrave: { label: "Engraving", help: "Up to 20 letters" },
      box: { label: "Box", choices: { wood: "Wooden", card: "Cardboard" } },
    }
    expect(addonsInLanguage(ADDONS, map).complete).toBe(true)
    expect(addonsInLanguage([], {}).complete).toBe(true)
  })

  it("refuses an add-on or a choice the product does not have", () => {
    expect(() => addonTextMapOf(ADDONS, { gift: { label: "Gift" } })).toThrow(
      "translation.addon_unknown"
    )
    expect(() => addonTextMapOf(ADDONS, { box: { choices: { metal: "Metal" } } })).toThrow(
      "translation.addon_unknown"
    )
    // A help the Turkish add-on lacks has nothing to translate
    expect(addonTextMapOf(ADDONS, { box: { label: "Box", help: "x" } })).toEqual({
      box: { label: "Box", help: null, choices: {} },
    })
  })

  it("takes text only: a price in the body is refused", () => {
    expect(AddonTextsInput.safeParse({ box: { label: "Box", price: 1 } }).success).toBe(false)
    expect(
      AddonTextsInput.safeParse({ box: { choices: { wood: { label: "W", price: 0 } } } }).success
    ).toBe(false)
    expect(storedAddonTextMap({ box: { price: 3 } })).toEqual({})
    expect(storedAddonTextMap(null)).toEqual({})
  })
})
