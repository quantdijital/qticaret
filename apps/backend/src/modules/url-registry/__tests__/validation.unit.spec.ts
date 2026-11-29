import { assertClaimable } from "../validation"

const claim = (path: string) => () => {
  assertClaimable({ locale: "tr", path })
}

describe("assertClaimable (docs/13 §2.2, adr/0017 Ek 2026-11-23)", () => {
  it.each(["/arama", "/sepet", "/blog/kategori", "/sitemap-urunler"])(
    "refuses %s, a path the storefront keeps",
    (path) => {
      expect(claim(path)).toThrow("seo.path_reserved")
    }
  )

  it.each([
    "/sepet/indirim",
    "/yasal/kvkk",
    "/hediye-karti/bakiye",
    "/hesap/siparisler/x",
    "/sitemap-x/y",
  ])("refuses %s: under a root the storefront's own routes answer", (path) => {
    expect(claim(path)).toThrow("seo.path_reserved")
  })

  it.each(["/en", "/en/sef-bicagi", "/en/urun/sef-bicagi", "/en-eu/x"])(
    'refuses %s: a language root\'s (docs/24 §3 "0")',
    (path) => {
      expect(claim(path)).toThrow("seo.path_locale_root")
    }
  )

  it.each([
    "/urun/sef-bicagi",
    // Turkish words that are language codes too stay the shops'
    "/su",
    "/et",
    "/en-iyi-bicaklar",
    "/urun/en",
    "/kategori/mutfak/bicaklar",
    "/marka/ornek-marka",
    "/koleksiyon/yaz-indirimi",
    "/blog/bicak-bakimi",
    "/blog/kategori/bakim",
    "/hediyelik-esyalar/caki-kutusu",
    "/hesap-makineleri/bilimsel",
    "/caki-kutusu",
  ])("lets a record take %s", (path) => {
    expect(claim(path)).not.toThrow()
  })
})

describe("assertClaimable in another language (docs/24 §3 C3)", () => {
  const english = (path: string) => () => {
    assertClaimable({ locale: "en", path })
  }

  it.each([
    "/cart",
    "/checkout/card",
    "/account",
    "/policies/privacy",
    "/blog/tagged",
    "/blog/category",
    "/product",
    "/api",
    "/sitemap-products",
  ])("refuses %s in English: the storefront's own there", (path) => {
    expect(english(path)).toThrow("seo.path_reserved")
  })

  it.each(["/en", "/en/chef-knife", "/en-eu/x"])("refuses %s in English too", (path) => {
    expect(english(path)).toThrow("seo.path_locale_root")
  })

  it.each([
    "/product/chef-knife",
    "/category/kitchen/knives",
    "/brand/acme",
    "/collection/summer",
    "/blog/knife-care",
    "/blog/tagged/care",
    "/chef-knife",
    // Turkish system words are plain slugs in English
    "/sepet",
    "/urun/x",
  ])("lets an English record take %s", (path) => {
    expect(english(path)).not.toThrow()
  })

  it("keeps the Turkish rules as they were for the same paths", () => {
    expect(claim("/sepet")).toThrow("seo.path_reserved")
    expect(claim("/cart")).not.toThrow()
    expect(claim("/product/x")).not.toThrow()
  })
})
