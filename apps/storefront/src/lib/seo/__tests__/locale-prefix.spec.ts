import { describe, expect, it } from "vitest"
import { PREFIXED_LOCALES, ROUTES } from "@qticaret/ui/routes"
import type { RouteKey } from "@qticaret/ui/routes"
import { localeRouteOf, prefixedPathOf } from "../locale-prefix"
import { isCataloguePage, isSystemPath, normalizedPath, resolvesAt, SYSTEM_ROOTS } from "../paths"

const ON = ["en"] as const
const OFF: readonly string[] = []
const routeOfPage = (path: string) => localeRouteOf(path, ON, (page) => resolvesAt(page, ""))

describe("prefixedPathOf (docs/24 B-2)", () => {
  it("reads a turned-on language's prefix, its case aside", () => {
    expect(prefixedPathOf("/en", ON)).toEqual({ locale: "en", rest: "/" })
    expect(prefixedPathOf("/en/cart", ON)).toEqual({ locale: "en", rest: "/cart" })
    expect(prefixedPathOf("/EN/Cart", ON)).toEqual({ locale: "en", rest: "/Cart" })
  })

  it("knows no prefix of a language turned off, nor a longer root or a Turkish slug", () => {
    expect(prefixedPathOf("/en/cart", OFF)).toBeNull()
    expect(prefixedPathOf("/en-eu/x", ON)).toBeNull()
    expect(prefixedPathOf("/english", ON)).toBeNull()
    expect(prefixedPathOf("/", ON)).toBeNull()
    expect(prefixedPathOf("/sepet", ON)).toBeNull()
  })

  it("is generic over the route map's languages", () => {
    for (const locale of PREFIXED_LOCALES) {
      expect(prefixedPathOf(`/${locale}/x`, [locale])?.locale).toBe(locale)
    }
  })
})

describe("the path checks under a turned-on language", () => {
  it("read the segment after the prefix, against that language's roots", () => {
    expect(isSystemPath("/en/cart", ON)).toBe(true)
    expect(isSystemPath("/en/account/orders", ON)).toBe(true)
    expect(isSystemPath("/en/pay/tok", ON)).toBe(true)
    expect(isSystemPath("/en/preview/x", ON)).toBe(true)
    // A Turkish root under the prefix is no page of that language
    expect(isSystemPath("/en/sepet", ON)).toBe(false)
    expect(isSystemPath("/en/api/search/suggest", ON)).toBe(false)
    expect(isSystemPath("/en", ON)).toBe(false)
    expect(isSystemPath("/en/shop", ON)).toBe(false)
  })

  it("give every Turkish system page with a root of its own a counterpart", () => {
    const owned = (Object.keys(ROUTES) as RouteKey[]).filter(
      (key) => ROUTES[key].tr.split("/").length === 2
    )
    for (const key of owned) {
      const root = ROUTES[key].tr.slice(1)
      if ((SYSTEM_ROOTS as readonly string[]).includes(root)) {
        expect(isSystemPath(ROUTES[key].en, ON), key).toBe(true)
      }
    }
  })

  it("never resolve a prefixed address: no record has one before phase C", () => {
    for (const path of ["/en", "/en/urun/x", "/en/shop", "/en/cart"]) {
      expect(resolvesAt(path, "", ON), path).toBe(false)
    }
    expect(resolvesAt("/en", "?p=12", ON)).toBe(false)
    // The Turkish paths as before
    expect(resolvesAt("/urun/x", "", ON)).toBe(true)
    expect(resolvesAt("/sepet", "", ON)).toBe(false)
  })

  it("rate-limit the same pages a crawler reads: the search and every non-system page", () => {
    for (const path of ["/en", "/en/shop", "/en/search", "/en/urun/x"]) {
      expect(isCataloguePage(path, ON), path).toBe(true)
    }
    for (const path of ["/en/cart", "/en/checkout/return", "/en/pay/x"]) {
      expect(isCataloguePage(path, ON), path).toBe(false)
    }
  })

  it("normalise the prefix to lower case and a system page's token by its case", () => {
    expect(normalizedPath("/EN/Cart/", ON)).toBe("/en/Cart")
    expect(normalizedPath("/EN/Urun/X", ON)).toBe("/en/urun/x")
    expect(normalizedPath("/en/", ON)).toBe("/en")
    expect(normalizedPath("/en//pay/AbC", ON)).toBe("/en/pay/AbC")
    expect(normalizedPath("/en/pay/AbC", ON)).toBeNull()
    expect(normalizedPath("/en/preview/sfl_AbC.x.Y", ON)).toBeNull()
  })

  it("leave every check as today while the language is off", () => {
    expect(isSystemPath("/en/cart", OFF)).toBe(false)
    expect(resolvesAt("/en/cart", "", OFF)).toBe(true)
    expect(isCataloguePage("/en/cart", OFF)).toBe(true)
    expect(normalizedPath("/en/pay/AbC", OFF)).toBe("/en/pay/abc")
    expect(normalizedPath("/EN/Cart/", OFF)).toBe("/en/cart")
  })
})

describe("localeRouteOf (docs/24 B-2)", () => {
  it("gives a system page's Turkish folder route, parameters and all", () => {
    expect(routeOfPage("/en")).toMatchObject({ locale: "en", page: "/" })
    expect(routeOfPage("/en/cart")).toMatchObject({ locale: "en", page: "/sepet" })
    expect(routeOfPage("/en/shop")).toMatchObject({ locale: "en", page: "/magaza" })
    expect(routeOfPage("/en/shop")?.key).toBe("shop")
    expect(routeOfPage("/en/orders/o_1/voucher")).toMatchObject({
      locale: "en",
      page: "/siparis/o_1/voucher",
    })
    expect(routeOfPage("/en/pay/a%2Fb")).toMatchObject({ locale: "en", page: "/ode/a%2Fb" })
    expect(routeOfPage("/en/preview/tok/quick-view")).toMatchObject({
      locale: "en",
      page: "/onizleme/tok/hizli-bakis",
    })
    expect(routeOfPage("/en/checkout/return")).toMatchObject({ locale: "en", page: "/odeme/sonuc" })
  })

  it("answers a 404 for a record, a Turkish name, a resolved page or a deeper path", () => {
    for (const path of [
      "/en/urun/keten-gomlek",
      "/en/sepet",
      "/en/sale",
      "/en/blog/category",
      "/en/blog/x",
      "/en/cart/x",
      "/en/api/yenile",
    ]) {
      expect(routeOfPage(path), path).toEqual({ locale: "en", page: null, key: null })
    }
  })

  it("is nothing for a Turkish path or a language turned off", () => {
    expect(routeOfPage("/sepet")).toBeNull()
    expect(routeOfPage("/")).toBeNull()
    expect(localeRouteOf("/en/cart", OFF, () => false)).toBeNull()
  })
})
