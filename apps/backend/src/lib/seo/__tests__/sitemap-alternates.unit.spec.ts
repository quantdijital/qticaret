import { hreflangSet } from "../hreflang"
import { SITEMAP_LIMITS, urlsetFiles } from "../sitemap"
import type { SitemapEntry } from "../sitemap"

const ORIGIN = "https://magaza.example.com"
const URLSET =
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n'

const turkish = (index: number): SitemapEntry => ({
  loc: `${ORIGIN}/urun/urun-${String(index)}`,
  lastmod: new Date("2026-10-26T10:00:00Z"),
  images: [`https://cdn.example.com/${String(index)}.webp`],
})

const paths = { tr: "/urun/keten-gomlek", en: "/product/linen-shirt" }
const set = (locale: string) =>
  hreflangSet({
    locale,
    paths,
    locales: ["en"],
    xDefault: null,
    host: "magaza.example.com",
  })

describe("sitemap language versions (docs/24 K8, K20)", () => {
  it("writes a one-language shop's files byte for byte as before languages", () => {
    const [file] = urlsetFiles("products", [turkish(1), { ...turkish(2), alternates: [] }])
    expect(file?.content).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
        URLSET +
        "<url><loc>https://magaza.example.com/urun/urun-1</loc><lastmod>2026-10-26</lastmod><image:image><image:loc>https://cdn.example.com/1.webp</image:loc></image:image></url>\n" +
        "<url><loc>https://magaza.example.com/urun/urun-2</loc><lastmod>2026-10-26</lastmod><image:image><image:loc>https://cdn.example.com/2.webp</image:loc></image:image></url>\n" +
        "</urlset>\n"
    )
  })

  it("names every version of a page, itself and x-default included, in each language's file", () => {
    const [tr] = urlsetFiles("products", [
      { loc: `${ORIGIN}/urun/keten-gomlek`, lastmod: null, alternates: set("tr") },
    ])
    const [en] = urlsetFiles("products-en", [
      { loc: `${ORIGIN}/en/product/linen-shirt`, lastmod: null, alternates: set("en") },
    ])
    const links =
      '<xhtml:link rel="alternate" hreflang="tr" href="https://magaza.example.com/urun/keten-gomlek"/>' +
      '<xhtml:link rel="alternate" hreflang="en" href="https://magaza.example.com/en/product/linen-shirt"/>' +
      '<xhtml:link rel="alternate" hreflang="x-default" href="https://magaza.example.com/en/product/linen-shirt"/>'
    expect(tr?.content).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"')
    expect(tr?.content).toContain(
      `<url><loc>https://magaza.example.com/urun/keten-gomlek</loc>${links}</url>`
    )
    expect(en?.name).toBe("sitemap-products-en-1.xml")
    expect(en?.content).toContain(
      `<url><loc>https://magaza.example.com/en/product/linen-shirt</loc>${links}</url>`
    )
  })

  it("splits a file with versions sooner, as each URL carries a link per language", () => {
    const entries = Array.from(
      { length: SITEMAP_LIMITS.alternateUrls + 1 },
      (_, index): SitemapEntry => ({
        loc: `${ORIGIN}/urun/${String(index)}`,
        lastmod: null,
        alternates: [
          { locale: "tr", url: `${ORIGIN}/urun/${String(index)}` },
          { locale: "en", url: `${ORIGIN}/en/product/${String(index)}` },
        ],
      })
    )
    expect(urlsetFiles("products", entries).map(({ name, urls }) => [name, urls])).toEqual([
      ["sitemap-products-1.xml", SITEMAP_LIMITS.alternateUrls],
      ["sitemap-products-2.xml", 1],
    ])
    expect(SITEMAP_LIMITS.alternateUrls).toBeGreaterThanOrEqual(10_000)
    expect(SITEMAP_LIMITS.alternateUrls).toBeLessThanOrEqual(20_000)
  })
})
