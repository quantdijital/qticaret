import { isCountryCode, isTurkeyCountry, normalizeCountryCode } from "../country"

describe("country codes read alike everywhere (PR #561 review)", () => {
  it("trims and lower-cases a code", () => {
    expect(normalizeCountryCode(" TR ")).toBe("tr")
    expect(normalizeCountryCode("De\n")).toBe("de")
    expect(normalizeCountryCode(null)).toBe("")
    expect(normalizeCountryCode(undefined)).toBe("")
  })

  it("takes Turkey with any spacing or case, and nothing else", () => {
    for (const code of ["tr", "TR", " tr", "TR ", "tr\n", "\tTr"]) {
      expect(isTurkeyCountry(code)).toBe(true)
    }
    for (const code of ["", " ", null, undefined, "de", "t r", "tur"]) {
      expect(isTurkeyCountry(code)).toBe(false)
    }
  })

  it("is a code only with exactly two letters a-z", () => {
    expect(isCountryCode("tr")).toBe(true)
    expect(isCountryCode("tur")).toBe(false)
    expect(isCountryCode("t")).toBe(false)
    expect(isCountryCode("t1")).toBe(false)
    expect(isCountryCode("TR")).toBe(false)
  })
})
