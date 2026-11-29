import { describe, expect, it } from "vitest"
import {
  alternatesIn,
  counterpartOf,
  isBotAgent,
  languageLinksOf,
  suggestedLocale,
} from "../lib/languages"

describe("languageLinksOf (docs/24 B-6)", () => {
  it("gives no link while the shop serves one language", () => {
    expect(languageLinksOf("/sepet", "tr", [])).toEqual([])
  })

  it("links a system page to its counterpart through the route map, both ways", () => {
    expect(languageLinksOf("/sepet", "tr", ["en"])).toEqual([
      { locale: "tr", lang: "tr", name: "Türkçe", href: "/sepet", current: true },
      { locale: "en", lang: "en", name: "English", href: "/en/cart", current: false },
    ])
    const english = languageLinksOf("/en/cart", "en", ["en"])
    expect(english.map((link) => [link.locale, link.href, link.current])).toEqual([
      ["tr", "/sepet", false],
      ["en", "/en/cart", true],
    ])
    expect(counterpartOf("/siparis/ord_1", "en")).toBe("/en/orders/ord_1")
    expect(counterpartOf("/en", "tr")).toBe("/")
    expect(counterpartOf("/", "en")).toBe("/en")
  })

  it("links a record page through its hreflang set, else the language's home", () => {
    expect(counterpartOf("/urun/kamp-bicagi", "en")).toBe("/en")
    expect(counterpartOf("/urun/kamp-bicagi", "en", { en: "/en/product/camp-knife" })).toBe(
      "/en/product/camp-knife"
    )
    expect(counterpartOf("/en/product/camp-knife", "tr", {})).toBe("/")
  })

  it("names the page's own language by the system page's own address even if handed the folder", () => {
    // The proxy draws `/en/cart` from the `/sepet` folder: the English link stays English
    const links = languageLinksOf("/sepet", "en", ["en"])
    expect(links.find((link) => link.current)?.href).toBe("/en/cart")
  })
})

describe("suggestedLocale", () => {
  const links = languageLinksOf("/", "tr", ["en"])

  it("offers the first browser language the shop serves when it is not the page's", () => {
    expect(suggestedLocale(["en-GB", "tr"], "tr", links)).toBe("en")
    expect(suggestedLocale(["de-DE", "en"], "tr", links)).toBe("en")
  })

  it("offers nothing to a reader of the page's language or of none served", () => {
    expect(suggestedLocale(["tr-TR", "en"], "tr", links)).toBeNull()
    expect(suggestedLocale(["de", "fr"], "tr", links)).toBeNull()
    expect(suggestedLocale([], "tr", links)).toBeNull()
    expect(suggestedLocale(["en"], "tr", [])).toBeNull()
  })
})

describe("isBotAgent", () => {
  it("knows crawlers and headless checkers, not browsers", () => {
    for (const agent of [
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      "Mozilla/5.0 (compatible; bingbot/2.0)",
      "Mozilla/5.0 (compatible; YandexBot/3.0)",
      "Mozilla/5.0 HeadlessChrome/120.0",
      "",
    ]) {
      expect(isBotAgent(agent), agent).toBe(true)
    }
    expect(isBotAgent("Mozilla/5.0 (Macintosh) AppleWebKit/605 Safari/605")).toBe(false)
  })
})

describe("alternatesIn", () => {
  it("reads the head's hreflang links, a same-host address as its path", () => {
    const links = [
      { hreflang: "tr", href: "https://shop.example/urun/x" },
      { hreflang: "en", href: "https://shop.example/en/product/x" },
      { hreflang: "x-default", href: "https://shop.example/en/product/x" },
    ].map((attrs) => ({ getAttribute: (name: string) => attrs[name as keyof typeof attrs] }))
    const doc = { querySelectorAll: () => links } as unknown as Document
    expect(alternatesIn(doc, "https://shop.example")).toEqual({
      tr: "/urun/x",
      en: "/en/product/x",
    })
  })
})
