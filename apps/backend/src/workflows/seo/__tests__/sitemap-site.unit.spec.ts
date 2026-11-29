import { urlsetFiles } from "../../../lib/seo/sitemap"
import { openSitePages, siteEntriesFor } from "../sitemap-site"

jest.mock("../../storefront/layout-read", () => ({ publishedLayout: jest.fn() }))

const ORIGIN = "https://magaza.example.com"
const LANGUAGES = { host: "magaza.example.com", locales: ["en"], xDefault: null }
const DRAWN = { en: ["home", "shop", "categories", "brands", "blog", "reviews"] }
const PAGES = ["home", "shop", "categories"] as const

describe("the storefront's own pages in the sitemap (docs/24 C8, K8, K23)", () => {
  it("lists exactly the Turkish entries while English is off, drawn or not", () => {
    const off = siteEntriesFor(ORIGIN, PAGES, { ...LANGUAGES, locales: [] }, {}, DRAWN)
    expect(off.other.size).toBe(0)
    expect(off.tr).toEqual([
      { loc: `${ORIGIN}/`, lastmod: null },
      { loc: `${ORIGIN}/magaza`, lastmod: null },
      { loc: `${ORIGIN}/kategoriler`, lastmod: null },
    ])
    // On, but no page whole (or none drawn, as today): the same bytes
    const notWhole = siteEntriesFor(ORIGIN, PAGES, LANGUAGES, { en: () => false }, DRAWN)
    const notDrawn = siteEntriesFor(ORIGIN, PAGES, LANGUAGES, { en: () => true })
    for (const listed of [notWhole, notDrawn]) {
      expect(listed.other.size).toBe(0)
      expect(urlsetFiles("site", listed.tr)).toEqual(urlsetFiles("site", off.tr))
    }
  })

  it("pairs a whole English page with its Turkish one, both ways, x-default once", () => {
    const whole = (page: string) => page !== "home"
    const listed = siteEntriesFor(ORIGIN, PAGES, LANGUAGES, { en: whole }, DRAWN)
    const english = listed.other.get("en") ?? []
    expect(english.map((entry) => entry.loc)).toEqual([
      `${ORIGIN}/en/shop`,
      `${ORIGIN}/en/categories`,
    ])
    const shopTr = listed.tr.find((entry) => entry.loc === `${ORIGIN}/magaza`)
    const shopEn = english[0]
    const pair = [
      { locale: "tr", url: `${ORIGIN}/magaza` },
      { locale: "en", url: `${ORIGIN}/en/shop` },
      { locale: "x-default", url: `${ORIGIN}/en/shop` },
    ]
    expect(shopTr?.alternates).toEqual(pair)
    expect(shopEn?.alternates).toEqual(pair)
    // The incomplete home page: Turkish alone, no alternates
    expect(listed.tr[0]).toEqual({ loc: `${ORIGIN}/`, lastmod: null })
  })

  it("lists the English blog index only while a post is open there, paired both ways", () => {
    const pages = ["shop", "blog"] as const
    const whole = { shell: true, home: true }
    // The real list: English draws the blog index (and not the shop page)
    const none = siteEntriesFor(ORIGIN, pages, LANGUAGES, { en: openSitePages(whole, false) })
    expect(none.other.size).toBe(0)
    expect(none.tr.every((entry) => entry.alternates === undefined)).toBe(true)
    const one = siteEntriesFor(ORIGIN, pages, LANGUAGES, { en: openSitePages(whole, true) })
    const pair = [
      { locale: "tr", url: `${ORIGIN}/blog` },
      { locale: "en", url: `${ORIGIN}/en/blog` },
      { locale: "x-default", url: `${ORIGIN}/en/blog` },
    ]
    expect(one.other.get("en")).toEqual([
      { loc: `${ORIGIN}/en/blog`, lastmod: null, alternates: pair },
    ])
    expect(one.tr).toEqual([
      { loc: `${ORIGIN}/magaza`, lastmod: null },
      { loc: `${ORIGIN}/blog`, lastmod: null, alternates: pair },
    ])
    // Its design not whole: closed, posts or not
    expect(openSitePages({ shell: false, home: false }, true)("blog")).toBe(false)
    expect(openSitePages(whole, false)("shop")).toBe(true)
  })

  it("follows the shop's x-default choice", () => {
    const listed = siteEntriesFor(
      ORIGIN,
      ["shop"],
      { ...LANGUAGES, xDefault: "tr" },
      { en: () => true },
      DRAWN
    )
    expect(listed.tr[0]?.alternates?.at(-1)).toEqual({
      locale: "x-default",
      url: `${ORIGIN}/magaza`,
    })
  })
})
