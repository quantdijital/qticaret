import { appOriginsOf, isAppOrigin, staffAppOrigins, withAppOrigins } from "../origins"

describe("STAFF_APP_ORIGINS (adr/0094 Ek 2026-12-11 §3)", () => {
  it.each([
    ["the iOS origin", "capacitor://localhost"],
    ["both origins, spaced", "capacitor://localhost, https://localhost"],
    ["nothing", undefined],
  ])("takes %s", (_label, value) => {
    expect(staffAppOrigins.safeParse(value).success).toBe(true)
  })

  it.each([
    ["any other origin", "https://evil.example"],
    ["a known origin beside an unknown one", "capacitor://localhost,https://evil.example"],
    ["a port", "https://localhost:8443"],
    ["a path", "capacitor://localhost/"],
  ])("refuses %s, so the shop does not start", (_label, value) => {
    expect(staffAppOrigins.safeParse(value).success).toBe(false)
  })

  it("names each app origin once", () => {
    expect(appOriginsOf("https://localhost, https://localhost,capacitor://localhost")).toEqual([
      "https://localhost",
      "capacitor://localhost",
    ])
    expect(appOriginsOf(undefined)).toEqual([])
  })
})

describe("withAppOrigins", () => {
  it("adds the app's origins after the list, once", () => {
    expect(
      withAppOrigins(
        "https://panel.example,https://localhost",
        "capacitor://localhost,https://localhost"
      )
    ).toBe("https://panel.example,https://localhost,capacitor://localhost")
  })

  it("leaves the list as it is without app origins", () => {
    expect(withAppOrigins("https://panel.example", undefined)).toBe("https://panel.example")
  })
})

describe("isAppOrigin", () => {
  it.each([
    ["capacitor://localhost", true],
    ["https://localhost", true],
    ["https://panel.example", false],
    ["null", false],
    [undefined, false],
  ])("%s → %s", (origin, expected) => {
    expect(isAppOrigin(origin)).toBe(expected)
  })
})
