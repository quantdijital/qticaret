import {
  CATALOG_LOCALE,
  LOCALE_ROOTS,
  STOREFRONT_LOCALES,
  isStorefrontLocale,
  storefrontLocaleOf,
  storefrontPathIn,
} from "../index"

describe("STOREFRONT_LOCALES (docs/24 §3 B-4)", () => {
  it("is the default language first, then every language root: one list", () => {
    expect(STOREFRONT_LOCALES[0]).toBe(CATALOG_LOCALE)
    expect(STOREFRONT_LOCALES.slice(1)).toEqual([...LOCALE_ROOTS])
  })

  it("holds Turkish and English today", () => {
    expect(STOREFRONT_LOCALES).toEqual(["tr", "en"])
  })
})

describe("storefrontLocaleOf", () => {
  it.each([undefined, null, ""])("takes none (%p) as the default language", (value) => {
    expect(storefrontLocaleOf(value)).toBe("tr")
  })

  it.each(["tr", "en"])("takes the storefront language %s as itself", (value) => {
    expect(storefrontLocaleOf(value)).toBe(value)
  })

  it.each([
    "de",
    "xx",
    "EN",
    "en-US",
    "en-eu",
    "tr|/x",
    "../x",
    "1",
    " en",
    ["en"],
    { en: true },
    1,
  ])("refuses %p, so it opens no cache entry", (value) => {
    expect(storefrontLocaleOf(value)).toBeNull()
    expect(isStorefrontLocale(value)).toBe(false)
  })
})

describe("storefrontPathIn", () => {
  it("leaves the default language's paths as stored", () => {
    expect(storefrontPathIn("tr", "/bicak")).toBe("/bicak")
    expect(storefrontPathIn("tr", "/")).toBe("/")
  })

  it("puts another language's paths under its root", () => {
    expect(storefrontPathIn("en", "/knife")).toBe("/en/knife")
    expect(storefrontPathIn("en", "/")).toBe("/en")
  })
})
