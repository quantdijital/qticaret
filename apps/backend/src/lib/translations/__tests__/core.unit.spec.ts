import { invalidCoreTranslationField, isCoreTranslationValue } from "../core"

describe("isCoreTranslationValue", () => {
  it("takes one clean line up to 255 characters for a title or name", () => {
    expect(isCoreTranslationValue("title", "Chef's knife")).toBe(true)
    expect(isCoreTranslationValue("title", "x".repeat(255))).toBe(true)
    expect(isCoreTranslationValue("title", "x".repeat(256))).toBe(false)
    expect(isCoreTranslationValue("name", "Knives\nand more")).toBe(false)
    expect(isCoreTranslationValue("title", "bell\u0007")).toBe(false)
    expect(isCoreTranslationValue("title", "\ud800")).toBe(false)
  })

  it("takes paragraphs in a description, within the description's cap", () => {
    expect(isCoreTranslationValue("description", "One.\n\nTwo.\r\nThree\tfour")).toBe(true)
    expect(isCoreTranslationValue("description", "x".repeat(20_001))).toBe(false)
    expect(isCoreTranslationValue("description", "null\u0000byte")).toBe(false)
  })

  it("takes null (a cleared field) and refuses anything but text", () => {
    expect(isCoreTranslationValue("title", null)).toBe(true)
    expect(isCoreTranslationValue("title", 5)).toBe(false)
    expect(isCoreTranslationValue("title", { html: "<b>" })).toBe(false)
  })
})

describe("invalidCoreTranslationField", () => {
  it("names the first bad field of a create or update", () => {
    expect(
      invalidCoreTranslationField([
        { reference: "product", translations: { title: "Knife" } },
        { id: "t_1", translations: { subtitle: "ok", title: "a\u001bb" } },
      ])
    ).toBe("title")
  })

  it("passes clean writes, deletions and entries without values", () => {
    expect(
      invalidCoreTranslationField([
        { translations: { title: "Knife", description: "Forged.\nSharp." } },
        { id: "t_1", locale_code: "en" },
      ])
    ).toBeNull()
    expect(invalidCoreTranslationField(undefined)).toBeNull()
    expect(invalidCoreTranslationField(["t_1"])).toBeNull()
  })

  it("refuses a values map that is no map, or too wide", () => {
    expect(invalidCoreTranslationField([{ translations: "Knife" }])).toBe("translations")
    expect(invalidCoreTranslationField([{ translations: ["Knife"] }])).toBe("translations")
    const wide = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`f${String(i)}`, "x"]))
    expect(invalidCoreTranslationField([{ translations: wide }])).toBe("translations")
  })
})
