import { describe, expect, it } from "vitest"
import type { SeoPayload } from "@qticaret/types"
import { metadataOf } from "../metadata"
import { pagedSeo } from "../paging"
import { HOME_SEO } from "./fixtures/tr-seo-pages"

const TR = "https://magaza.example/kategori/kupalar"
const EN = "https://magaza.example/en/category/mugs"

const SET: SeoPayload["hreflang"] = [
  { locale: "tr", url: TR },
  { locale: "en", url: EN },
  { locale: "x-default", url: EN },
]

const page = (overrides: Partial<SeoPayload> = {}): SeoPayload => ({
  ...HOME_SEO,
  canonical: TR,
  openGraph: { ...HOME_SEO.openGraph, url: TR },
  hreflang: SET,
  ...overrides,
})

const t = (key: string, values?: Record<string, unknown>) =>
  key === "listing.page_n" ? `Sayfa ${String(values?.["page"])}` : key

describe("metadataOf's language versions (docs/24 B-5, K6, K7)", () => {
  it("prints the backend's set as <head> alternates beside the page's own canonical", () => {
    expect(metadataOf(page()).alternates).toEqual({
      canonical: TR,
      languages: { tr: TR, en: EN, "x-default": EN },
    })
  })

  it("prints only the canonical on a one-language shop, as before languages", () => {
    expect(metadataOf(page({ hreflang: [] })).alternates).toEqual({ canonical: TR })
    expect(metadataOf(page({ hreflang: [] })).alternates).not.toHaveProperty("languages")
  })

  it("prints no set without a canonical, nor one the canonical is not in", () => {
    expect(metadataOf(page({ canonical: null })).alternates).toBeNull()
    expect(
      metadataOf(page({ canonical: "https://magaza.example/kategori/bardaklar" })).alternates
    ).toEqual({ canonical: "https://magaza.example/kategori/bardaklar" })
  })

  it("pairs a blog archive's numbered page with the same page in each language (K18)", () => {
    const seo = pagedSeo(page(), 2, t, "/kategori/kupalar")
    expect(metadataOf(seo).alternates).toEqual({
      canonical: `${TR}?sayfa=2`,
      languages: { tr: `${TR}?sayfa=2`, en: `${EN}?sayfa=2`, "x-default": `${EN}?sayfa=2` },
    })
    // A listing's page comes paged from resolve already: left as it is
    expect(pagedSeo(page(), 2, t).hreflang).toEqual(SET)
  })
})
