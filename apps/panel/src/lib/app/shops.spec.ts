import { afterEach, describe, expect, it } from "vitest"
import {
  forgetShop,
  rememberShops,
  rememberedShops,
  selectShop,
  selectedShop,
  shopOrigin,
} from "./shops"

const demo = { code: "demo", name: "Demo", panel_url: "https://demo.example/app" }

describe("app shops", () => {
  afterEach(() => {
    window.localStorage.clear()
  })

  it("takes only https panel addresses (http on this machine while developing)", () => {
    expect(shopOrigin("https://demo.example/x")).toBe("https://demo.example")
    expect(shopOrigin("http://demo.example")).toBeNull()
    expect(shopOrigin("javascript:alert(1)")).toBeNull()
    expect(shopOrigin("http://localhost:9000", true)).toBe("http://localhost:9000")
    expect(shopOrigin("http://localhost:9000", false)).toBeNull()
  })

  it("merges the control plane's list into what is known and drops bad entries", () => {
    rememberShops([demo])
    rememberShops([
      { ...demo, name: "Demo Bıçak" },
      { code: "x", name: "X", panel_url: "ftp://x.example" },
    ])
    expect(rememberedShops()).toEqual([{ ...demo, name: "Demo Bıçak" }])
  })

  it("remembers the chosen shop and forgets it with the shop", () => {
    rememberShops([demo])
    selectShop("demo")
    expect(selectedShop()?.code).toBe("demo")
    forgetShop("demo")
    expect(selectedShop()).toBeNull()
    expect(rememberedShops()).toEqual([])
  })
})
