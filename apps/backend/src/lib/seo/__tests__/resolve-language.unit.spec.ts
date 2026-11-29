import { resolveSeoPayload } from "../resolve"
import type { SeoShop, SeoSubject } from "../resolve"

/**
 * A record's `seo` object in another language (docs/24 §3 C8, K7, K12,
 * K22): the language's words, its own canonical, a reciprocal hreflang set
 * with the Turkish page, and no Turkish fixed word from the shop's templates.
 */
const SHOP: SeoShop = {
  name: "Atölye",
  canonicalHost: "shop.example",
  indexing: true,
  titleTemplates: {
    product: "{ürün_adı} | {marka} | {mağaza}",
    category: "{kategori} Modelleri ve Fiyatları | {mağaza}",
    brand: "{marka} Ürünleri | {mağaza}",
    page: "{başlık} | {mağaza}",
    post: "{başlık} | {mağaza}",
    landing: "{başlık} | {mağaza}",
  },
  descriptionTemplates: { product: "{kısa_açıklama}. {fiyat_cümlesi} {kargo_cümlesi}" },
  locales: ["en"],
  xDefault: null,
}

const category = (locale: string, path: string, name: string): SeoSubject => ({
  kind: "category",
  path,
  name,
  description: "",
  tokens: {},
  overrides: null,
  image: null,
  trail: [],
  listing: [],
  locale,
  alternates: { tr: "/kategori/bicaklar", en: "/category/knives" },
})

describe("a record's seo object in English", () => {
  it("titles and describes it in English, its own canonical, both ways in hreflang", () => {
    const en = resolveSeoPayload(category("en", "/en/category/knives", "Knives"), SHOP)
    expect(en.title).toBe("Knives | Atölye")
    expect(en.description).toBe(
      "Knives products at Atölye: browse prices and stock, filter and sort."
    )
    expect(en.canonical).toBe("https://shop.example/en/category/knives")
    expect(en.robots).toBe("index,follow")
    expect(en.hreflang).toEqual(
      expect.arrayContaining([
        { locale: "tr", url: "https://shop.example/kategori/bicaklar" },
        { locale: "en", url: "https://shop.example/en/category/knives" },
      ])
    )
    expect(JSON.stringify(en)).not.toMatch(/Modelleri|mağazasında|inceleyin/)
  })

  it("keeps the shop's Turkish templates on the Turkish page", () => {
    const tr = resolveSeoPayload(category("tr", "/kategori/bicaklar", "Bıçaklar"), SHOP)
    expect(tr.title).toBe("Bıçaklar Modelleri ve Fiyatları | Atölye")
    expect(tr.description).toMatch(/mağazasında/)
  })

  it("leaves the product description template, whose sentences are Turkish, to Turkish", () => {
    const subject: SeoSubject = {
      ...category("en", "/en/product/chef-knife", "Chef's knife"),
      kind: "product",
      tokens: { marka: null, kategori: "Knives" },
      summary: "A sharp knife.",
      alternates: { tr: "/urun/sef-bicagi", en: "/product/chef-knife" },
    }
    const en = resolveSeoPayload(subject, SHOP)
    expect(en.title).toBe("Chef's knife | Atölye")
    expect(en.description).toBe("A sharp knife.")
  })
})
