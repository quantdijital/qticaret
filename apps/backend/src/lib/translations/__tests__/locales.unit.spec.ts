import { LOCALE_ROOTS } from "../../seo/paths"
import { CATALOG_LOCALE, STOREFRONT_LOCALES } from "../../seo/locales"
import { TRANSLATION_LOCALES, isTranslationLocale, unsupportedTranslationLocales } from "../locales"

describe("translation locales", () => {
  it("are the storefront's language roots, the default language not among them", () => {
    expect(TRANSLATION_LOCALES).toEqual(LOCALE_ROOTS)
    expect([CATALOG_LOCALE, ...TRANSLATION_LOCALES]).toEqual(STOREFRONT_LOCALES)
    expect(TRANSLATION_LOCALES).toContain("en")
    expect(TRANSLATION_LOCALES).not.toContain("tr")
  })

  it.each([
    ["en", true],
    ["tr", false],
    ["EN", false],
    ["en-US", false],
    ["", false],
    [null, false],
    [["en"], false],
  ])("isTranslationLocale(%p) is %p", (value, expected) => {
    expect(isTranslationLocale(value)).toBe(expected)
  })

  it("lists each refused code once and skips entries that keep their language", () => {
    expect(
      unsupportedTranslationLocales([
        { locale_code: "en" },
        { locale_code: "fr-FR" },
        { locale_code: "fr-FR" },
        { id: "trans_1", translations: { title: "x" } },
        { locale_code: 3 },
        null,
      ])
    ).toEqual(["fr-FR", "number"])
  })

  it("refuses nothing when there are no entries", () => {
    expect(unsupportedTranslationLocales(undefined)).toEqual([])
    expect(unsupportedTranslationLocales("en")).toEqual([])
  })
})
