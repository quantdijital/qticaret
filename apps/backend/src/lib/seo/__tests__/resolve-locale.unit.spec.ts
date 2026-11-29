import { resolveSeoPayload } from "../resolve"
import type { SeoShop, SeoSubject } from "../resolve"

/**
 * A record's `seo` object in each language through the index gate (docs/24
 * C8, K7, K10): `alternates` holds only the gated paths, so the English
 * page is indexable with its own canonical and a reciprocal set exactly
 * when its English path is there.
 */

const HOST = "magaza.example.com"

const shop: SeoShop = {
  name: "Demo",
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
  locales: ["en"],
  xDefault: null,
}

const post = (overrides: Partial<SeoSubject>): SeoSubject => ({
  kind: "post",
  path: "/blog/bicak-bakimi",
  name: "Bıçak bakımı",
  description: "",
  tokens: {},
  overrides: null,
  image: null,
  trail: [],
  ...overrides,
})

const TR = `https://${HOST}/blog/bicak-bakimi`
const EN = `https://${HOST}/en/blog/knife-care`
const PAIR = { tr: "/blog/bicak-bakimi", en: "/blog/knife-care" }

describe("resolveSeoPayload through the index gate (docs/24 C8)", () => {
  it("opens a whole English page: index, its own canonical, the set both ways", () => {
    const english = resolveSeoPayload(
      post({ path: "/en/blog/knife-care", name: "Knife care", locale: "en", alternates: PAIR }),
      shop
    )
    const turkish = resolveSeoPayload(post({ alternates: PAIR }), shop)
    expect(english.robots).toBe("index,follow")
    expect(english.canonical).toBe(EN)
    const set = [
      { locale: "tr", url: TR },
      { locale: "en", url: EN },
      { locale: "x-default", url: EN },
    ]
    expect(english.hreflang).toEqual(set)
    expect(turkish.hreflang).toEqual(set)
  })

  it("keeps a closed English page noindex and out of the Turkish page's set", () => {
    const english = resolveSeoPayload(
      post({
        path: "/en/blog/knife-care",
        locale: "en",
        alternates: { tr: PAIR.tr },
      }),
      shop
    )
    expect(english.robots).toBe("noindex,follow")
    expect(english.hreflang).toEqual([])
    expect(resolveSeoPayload(post({ alternates: { tr: PAIR.tr } }), shop).hreflang).toEqual([])
  })

  it("leaves the Turkish page as it was without any open language (K23)", () => {
    const before = resolveSeoPayload(post({}), { ...shop, locales: [] })
    expect(resolveSeoPayload(post({ alternates: {} }), shop)).toEqual(before)
    expect(before.robots).toBe("index,follow")
    expect(before.hreflang).toEqual([])
  })
})
