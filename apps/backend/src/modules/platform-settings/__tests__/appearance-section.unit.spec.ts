import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { appearanceSection, upgrade } from "../sections/appearance"
import { parseStored } from "../sections/stored"

const { patch } = appearanceSection

describe("appearance section: the brand pictures' addresses", () => {
  it.each([
    "https://cdn.magaza.example/logo.svg",
    // The local file store (tests, a developer's machine): its own address
    "http://localhost/static/logo.svg",
    "/static/logo.png",
  ])("takes %s (which one is the shop's upload is the workflow's to say)", (url) => {
    expect(patch.safeParse({ logo_light_url: url, favicon_url: url }).success).toBe(true)
  })

  it.each([
    ["a backslash", "/\\evil.example/logo.png"],
    ["a backslash in a host", "https://cdn.magaza.example\\@evil.example/x.png"],
    ["a protocol-relative address", "//evil.example/logo.png"],
    // Browsers drop tabs and line breaks from addresses: `/\t/host` is `//host`
    ["a tab", "/\t/evil.example/logo.png"],
    ["a line break", "/\n/evil.example/logo.png"],
    ["a script", "javascript:alert(1)"],
    ["inline data", "data:image/svg+xml;base64,AAAA"],
  ])("refuses %s", (_name, url) => {
    expect(patch.safeParse({ logo_dark_url: url }).success).toBe(false)
  })
})

describe("appearance section: the surfaces' tone", () => {
  it("starts from the brand-tinted look a row saved before the choice keeps", () => {
    expect(appearanceSection.defaults.surface).toBe("brand")
  })

  it.each(["brand", "neutral", "warm", "cool"])("takes %s", (surface) => {
    expect(patch.safeParse({ surface }).success).toBe(true)
  })

  it("refuses a tone it does not know", () => {
    expect(patch.safeParse({ surface: "red" }).success).toBe(false)
  })
})

describe("appearance section: the main buttons' fill", () => {
  it("starts a new shop on ink buttons", () => {
    expect(appearanceSection.defaults.button).toBe("ink")
    expect(parseStored("appearance", undefined)).toMatchObject({ button: "ink" })
  })

  it.each(["ink", "brand"])("takes %s", (button) => {
    expect(patch.safeParse({ button }).success).toBe(true)
  })

  it("refuses a fill it does not know", () => {
    expect(patch.safeParse({ button: "red" }).success).toBe(false)
  })

  it("keeps the brand colour on the buttons of a shop that chose a colour of its own", () => {
    expect(parseStored("appearance", { brand_color: "#b42318", radius: "soft" })).toMatchObject({
      brand_color: "#b42318",
      button: "brand",
    })
  })

  it("gives the ink buttons to a saved look still on the default colour", () => {
    expect(parseStored("appearance", { brand_color: "#2f6feb", mode: "dark" })).toMatchObject({
      mode: "dark",
      button: "ink",
    })
  })

  // The cases packages/types' `buttonForSavedLook` is held to: the panel and the server agree
  const shared = JSON.parse(
    readFileSync(
      resolve(
        __dirname,
        "../../../../../../packages/types/src/__tests__/saved-look-buttons.cases.json"
      ),
      "utf8"
    )
  ) as { brand_color: string; button: "ink" | "brand" }[]

  it.each(shared)("gives $button buttons to a look saved with $brand_color", (look) => {
    expect(upgrade({ brand_color: look.brand_color })).toMatchObject({ button: look.button })
  })

  it("leaves a saved choice as it is", () => {
    expect(parseStored("appearance", { brand_color: "#b42318", button: "ink" })).toMatchObject({
      button: "ink",
    })
    expect(parseStored("appearance", { brand_color: "#2f6feb", button: "brand" })).toMatchObject({
      button: "brand",
    })
  })
})
