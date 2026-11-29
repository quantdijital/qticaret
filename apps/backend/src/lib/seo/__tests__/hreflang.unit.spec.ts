import { readListingQuery, filterKeysOf } from "../facets"
import { hreflangLocales, hreflangSet, pageHreflang, xDefaultOf } from "../hreflang"
import type { HreflangInput } from "../hreflang"
import { hreflangCode } from "../iso-codes"
import { listingSeo } from "../listing-seo"
import { resolveSeoPayload } from "../resolve"
import type { SeoPayload, SeoShop, SeoSubject } from "../resolve"

const HOST = "magaza.example.com"
const PATHS = { tr: "/urun/keten-gomlek", en: "/product/linen-shirt" }

const input = (overrides: Partial<HreflangInput> = {}): HreflangInput => ({
  locale: "tr",
  paths: PATHS,
  locales: ["en"],
  xDefault: null,
  host: HOST,
  ...overrides,
})

const TR_URL = "https://magaza.example.com/urun/keten-gomlek"
const EN_URL = "https://magaza.example.com/en/product/linen-shirt"

describe("hreflangSet (docs/24 §7)", () => {
  it("names each published language, itself included, and x-default at English", () => {
    expect(hreflangSet(input())).toEqual([
      { locale: "tr", url: TR_URL },
      { locale: "en", url: EN_URL },
      { locale: "x-default", url: EN_URL },
    ])
  })

  it("is the same set on every page of it (reciprocal and self-referencing, K7)", () => {
    expect(hreflangSet(input({ locale: "en" }))).toEqual(hreflangSet(input()))
  })

  it("is empty on a one-language shop: no language turned on (K10)", () => {
    expect(hreflangSet(input({ locales: [] }))).toEqual([])
  })

  it("leaves out a language the page has no published URL in, and with it the whole set", () => {
    expect(hreflangSet(input({ paths: { tr: PATHS.tr } }))).toEqual([])
    // A page that is not published in its own language belongs to no set
    expect(hreflangSet(input({ locale: "en", paths: { tr: PATHS.tr } }))).toEqual([])
  })

  it("needs the canonical host: every URL is absolute", () => {
    expect(hreflangSet(input({ host: null }))).toEqual([])
  })

  it("points x-default where the shop chose, while the page is published there (K17)", () => {
    const set = hreflangSet(input({ xDefault: "tr" }))
    expect(set.filter((link) => link.locale === "x-default")).toEqual([
      { locale: "x-default", url: TR_URL },
    ])
    expect(xDefaultOf(["tr", "en"], "de")).toBe("en")
    expect(xDefaultOf(["tr"], null)).toBeNull()
  })

  it("names only storefront languages with valid ISO codes, each once (K16)", () => {
    const set = hreflangSet(
      input({
        locales: ["en", "en", "xx", "EN", "de"],
        paths: { ...PATHS, xx: "/x", EN: "/y", de: "/z" },
      })
    )
    expect(set.map((link) => link.locale)).toEqual(["tr", "en", "x-default"])
    expect(new Set(set.map((link) => link.url)).size).toBe(2)
  })

  it("ignores a path that is no site path", () => {
    expect(hreflangSet(input({ paths: { ...PATHS, en: "https://evil.example/x" } }))).toEqual([])
    expect(hreflangSet(input({ paths: { ...PATHS, tr: "//evil.example/x" } }))).toEqual([])
  })
})

describe("hreflangCode (K16)", () => {
  it.each([
    ["tr", "tr"],
    ["en", "en"],
    ["en-gb", "en-GB"],
    ["xx", null],
    ["en-eu", null],
    ["EN", null],
    ["en_US", null],
    ["", null],
  ])("%s → %s", (locale, code) => {
    expect(hreflangCode(locale)).toBe(code)
  })
})

describe("hreflangLocales (docs/24 C8)", () => {
  it("names the turned-on languages the storefront knows; each page then gates its own path", () => {
    expect(hreflangLocales(["en"])).toEqual(["en"])
    expect(hreflangLocales(["en", "en", "tr", "xx"])).toEqual(["en"])
    expect(hreflangLocales([])).toEqual([])
    expect(hreflangLocales(undefined)).toEqual([])
  })
})

describe("pageHreflang", () => {
  it("prints the set only on an indexable page whose canonical is its own URL (K7)", () => {
    expect(pageHreflang(input(), TR_URL, "index,follow")).toHaveLength(3)
    expect(pageHreflang(input(), "https://magaza.example.com/urun/baska", "index,follow")).toEqual(
      []
    )
    expect(pageHreflang(input(), TR_URL, "noindex,follow")).toEqual([])
    expect(pageHreflang(input(), null, "index,follow")).toEqual([])
  })
})

const shop: SeoShop = {
  name: "Mağaza",
  canonicalHost: HOST,
  indexing: true,
  titleTemplates: {
    product: "{ürün_adı} | {mağaza}",
    category: "{kategori} | {mağaza}",
    brand: "{marka} | {mağaza}",
    page: "{başlık} | {mağaza}",
    post: "{başlık} | {mağaza}",
    landing: "{başlık} | {mağaza}",
  },
  descriptionTemplates: { product: "{kısa_açıklama}" },
}

const category = (overrides: Partial<SeoSubject> = {}): SeoSubject => ({
  kind: "category",
  path: "/kategori/kupalar",
  name: "Kupalar",
  description: "",
  tokens: {},
  overrides: null,
  image: null,
  trail: [],
  alternates: { tr: "/kategori/kupalar", en: "/category/mugs" },
  ...overrides,
})

describe("resolveSeoPayload's hreflang", () => {
  it("is empty for a Turkish-only shop, the record's other paths whatever they are", () => {
    expect(resolveSeoPayload(category(), shop).hreflang).toEqual([])
  })

  it("names the record's languages when the shop's are open", () => {
    const payload = resolveSeoPayload(category(), { ...shop, locales: ["en"], xDefault: null })
    expect(payload.hreflang.map((link) => link.locale)).toEqual(["tr", "en", "x-default"])
    expect(payload.hreflang[0]?.url).toBe(payload.canonical)
  })

  it("is empty when the page names another canonical or asks not to be indexed", () => {
    const open = { ...shop, locales: ["en"] }
    const overrides = {
      seo_title: null,
      seo_description: null,
      og_image_alt: null,
    }
    expect(
      resolveSeoPayload(
        category({
          overrides: {
            ...overrides,
            canonical_override: "/kategori/bardak",
            robots_override: null,
          },
        }),
        open
      ).hreflang
    ).toEqual([])
    expect(
      resolveSeoPayload(
        category({
          overrides: { ...overrides, canonical_override: null, robots_override: "noindex_follow" },
        }),
        open
      ).hreflang
    ).toEqual([])
  })
})

describe("listingSeo's hreflang (K18)", () => {
  const keys = filterKeysOf(["renk"])
  const queryOf = (search: string) => {
    const result = readListingQuery(new URLSearchParams(search), keys)
    if (result.kind !== "listing") {
      throw new Error("not a listing")
    }
    return result.query
  }
  const payload: SeoPayload = resolveSeoPayload(category(), { ...shop, locales: ["en"] })

  it("pairs a numbered page with the same page number in each language", () => {
    const seo = listingSeo(payload, queryOf("sayfa=2"), "/kategori/kupalar")
    expect(seo.hreflang).toEqual([
      { locale: "tr", url: "https://magaza.example.com/kategori/kupalar?sayfa=2" },
      { locale: "en", url: "https://magaza.example.com/en/category/mugs?sayfa=2" },
      { locale: "x-default", url: "https://magaza.example.com/en/category/mugs?sayfa=2" },
    ])
    expect(seo.hreflang[0]?.url).toBe(seo.canonical)
  })

  it("keeps the first page's set and gives a filtered or sorted page none", () => {
    expect(listingSeo(payload, queryOf(""), "/kategori/kupalar").hreflang).toEqual(payload.hreflang)
    expect(listingSeo(payload, queryOf("renk=mavi"), "/kategori/kupalar").hreflang).toEqual([])
    expect(listingSeo(payload, queryOf("renk=mavi&sayfa=2"), "/kategori/kupalar").hreflang).toEqual(
      []
    )
  })
})
