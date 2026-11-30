import type { Metadata } from "next"
import { describe, expect, it } from "vitest"
import { LOCALIZED_PAGE_KINDS } from "@qticaret/types/locale"
import { closedMetadata, gatedMetadata, isDrawnIn, isSitePage, siteHreflang } from "../locale-gate"
import type { SiteGate } from "../locale-gate"

const HOST = "https://magaza.example"

const shop = (canonical: string, robots = "index,follow"): Metadata => ({
  title: { absolute: "Mağaza | Demo" },
  alternates: { canonical },
  robots,
  openGraph: { title: "Mağaza", url: canonical, locale: "tr_TR" },
})

const gate = (overrides: Partial<SiteGate> = {}): SiteGate => ({
  page: "shop",
  locale: "tr",
  open: ["en"],
  xDefault: null,
  ...overrides,
})

const PAIR = {
  tr: `${HOST}/magaza`,
  en: `${HOST}/en/shop`,
  "x-default": `${HOST}/en/shop`,
}

describe("the storefront pages' index gate (docs/24 C8)", () => {
  it("draws records and, of its own pages, the blog index wholly in English (K22)", () => {
    expect(LOCALIZED_PAGE_KINDS).toEqual({
      en: [
        "product",
        "product_category",
        "product_collection",
        "brand",
        "landing",
        "post",
        "post_category",
        "post_tag",
        "post_author",
        "blog",
        "page",
      ],
    })
    expect(isDrawnIn("en", "shop")).toBe(false)
    expect(isDrawnIn("en", "blog")).toBe(true)
    expect(isDrawnIn("tr", "shop")).toBe(true)
    expect(isDrawnIn("en", "shop", { en: ["shop"] })).toBe(true)
    expect(isSitePage("shop")).toBe(true)
    expect(isSitePage("cart")).toBe(false)
  })

  it("leaves the Turkish page's metadata untouched while no language is open (K23)", () => {
    const metadata = shop(`${HOST}/magaza`)
    expect(gatedMetadata(metadata, gate({ open: [] }))).toBe(metadata)
  })

  it("adds only the hreflang set to the Turkish page of an open pair", () => {
    const metadata = shop(`${HOST}/magaza`)
    expect(gatedMetadata(metadata, gate())).toEqual({
      ...metadata,
      alternates: { canonical: `${HOST}/magaza`, languages: PAIR },
    })
  })

  it("gives an open English page its own canonical, og:url and the same set (K7)", () => {
    const metadata = gatedMetadata(shop(`${HOST}/en/shop`), gate({ locale: "en" }))
    expect(metadata.alternates).toEqual({ canonical: `${HOST}/en/shop`, languages: PAIR })
    expect(metadata.robots).toBe("index,follow")
    expect(metadata.openGraph).toEqual({
      title: "Mağaza",
      url: `${HOST}/en/shop`,
      locale: "en_US",
    })
  })

  it("keeps a closed English page as phase B had it", () => {
    const metadata = shop(`${HOST}/en/shop`)
    const closed = { ...metadata, alternates: null, robots: "noindex,follow" }
    expect(gatedMetadata(metadata, gate({ locale: "en", open: [] }))).toEqual({
      ...closed,
      openGraph: { title: "Mağaza", locale: "en_US" },
    })
    expect(closedMetadata(metadata, "tr")).toBe(metadata)
  })

  it("pairs page N with page N and names no set on a narrowed list (K18)", () => {
    expect(siteHreflang(gate(), `${HOST}/magaza?sayfa=3`, "index,follow")).toEqual({
      tr: `${HOST}/magaza?sayfa=3`,
      en: `${HOST}/en/shop?sayfa=3`,
      "x-default": `${HOST}/en/shop?sayfa=3`,
    })
    expect(siteHreflang(gate(), `${HOST}/magaza`, "noindex,follow")).toBeNull()
    const narrowed = shop(`${HOST}/magaza`, "noindex,follow")
    expect(gatedMetadata(narrowed, gate())).toBe(narrowed)
  })

  it("points x-default where the shop chose, else the first open language (K17)", () => {
    expect(siteHreflang(gate({ xDefault: "tr" }), `${HOST}/magaza`, "index,follow")).toEqual({
      ...PAIR,
      "x-default": `${HOST}/magaza`,
    })
    expect(siteHreflang(gate({ page: "home" }), `${HOST}/`, "index,follow")).toEqual({
      tr: `${HOST}/`,
      en: `${HOST}/en`,
      "x-default": `${HOST}/en`,
    })
  })
})
