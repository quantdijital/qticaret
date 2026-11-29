import type { MedusaContainer } from "@medusajs/framework/types"
import type { SeoSubject } from "../../../lib/seo/resolve"
import {
  brandInLanguage,
  collectionInLanguage,
  landingInLanguage,
} from "../payload-language-listing"

jest.mock("../payload-sources", () => ({
  listingItems: jest.fn((_c: unknown, owner: { entity_type: string }, locale: string) =>
    Promise.resolve([{ name: `${owner.entity_type} item`, path: `/${locale}/item` }])
  ),
  rowOf: jest.fn((_c: unknown, entity: string, _f: unknown, id: string) =>
    Promise.resolve(
      entity === "landing_page" ? { id, category_id: "pcat_2" } : { id, mpath: "pcat_1.pcat_2" }
    )
  ),
}))

jest.mock("../core-translations", () => ({
  coreTranslations: jest.fn((_c: unknown, reference: string, ids: string[]) =>
    Promise.resolve(
      new Map(
        ids.map((id) => [
          id,
          reference === "product_collection" ? { title: "Summer" } : { name: "Knives" },
        ])
      )
    )
  ),
}))

jest.mock("../payload-language", () => ({
  overridesIn: jest.fn(() =>
    Promise.resolve({
      seo_title: "English title",
      seo_description: null,
      og_image_alt: null,
      canonical_override: null,
      robots_override: null,
    })
  ),
  trailIn: jest.fn((_c: unknown, ids: string[]) =>
    Promise.resolve(ids.slice(1).map((id) => ({ name: "Knives", path: `/en/${id}` })))
  ),
}))

jest.mock("../../translations/store-reads", () => ({
  servedTranslations: jest.fn((_c: unknown, model: string, sources: { id: string }[]) =>
    Promise.resolve(
      new Map(
        sources.map((source) => [
          source.id,
          model === "brand"
            ? { name: "Forge", description: "An English text" }
            : { title: "Red knives", body_summary: "Our red knives" },
        ])
      )
    )
  ),
}))

const container = {} as MedusaContainer

const turkish = (kind: SeoSubject["kind"]): SeoSubject => ({
  kind,
  path: "/en/x",
  name: "Türkçe ad",
  description: "Türkçe açıklama",
  tokens: { kategori: "Bıçaklar" },
  overrides: {
    seo_title: "Türkçe başlık",
    seo_description: "Türkçe",
    canonical_override: "/tr-adres",
    robots_override: "noindex_follow",
    og_image_alt: "Türkçe alt",
  },
  image: { url: "https://cdn/x.jpg", alt: "Türkçe alt" },
  trail: [{ name: "Türkçe", path: "/turkce" }],
  listing: [{ name: "Türkçe ürün", path: "/turkce-urun" }],
})

/** Every text of a subject, to look for a Turkish leftover. */
const words = (subject: SeoSubject): string => JSON.stringify(subject)

describe("listing records' seo subjects in another language (docs/24 C8, K22)", () => {
  it("takes a collection's Medusa title and leaves its Turkish text out", async () => {
    const subject = await collectionInLanguage(container, turkish("collection"), "pcol_1", "en")
    expect(subject).toMatchObject({
      name: "Summer",
      description: "",
      trail: [],
      image: { url: "https://cdn/x.jpg", alt: "Summer" },
      listing: [{ name: "product_collection item", path: "/en/item" }],
    })
    // The language's own overrides, the page's robots kept, no Turkish canonical
    expect(subject.overrides).toMatchObject({
      seo_title: "English title",
      canonical_override: null,
      robots_override: "noindex_follow",
    })
    expect(words(subject)).not.toMatch(/Türkçe/)
  })

  it("takes a brand's approved row's name and text", async () => {
    const subject = await brandInLanguage(container, turkish("brand"), "brand_1", "en")
    expect(subject).toMatchObject({
      name: "Forge",
      description: "An English text",
      image: { alt: "Forge" },
      listing: [{ name: "brand item", path: "/en/item" }],
    })
    expect(words(subject)).not.toMatch(/Türkçe/)
  })

  it("takes a landing page's row, its category's English name and trail", async () => {
    const subject = await landingInLanguage(container, turkish("landing"), "lp_1", "en")
    expect(subject).toMatchObject({
      name: "Red knives",
      description: "Our red knives",
      tokens: { kategori: "Knives" },
      trail: [{ name: "Knives", path: "/en/pcat_2" }],
      listing: [{ name: "landing item", path: "/en/item" }],
    })
    // Its originality's robots stay as in Turkish
    expect(subject.overrides?.robots_override).toBe("noindex_follow")
    expect(words(subject)).not.toMatch(/Türkçe|Bıçaklar/)
  })
})
