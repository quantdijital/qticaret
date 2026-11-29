import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Resolution } from "@qticaret/types"

const words: { locale: "tr" | "en" } = vi.hoisted(() => ({ locale: "tr" }))

vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND")
  },
}))
vi.mock("@/lib/i18n/request", () => ({
  requestT: () => Promise.resolve(Object.assign((key: string) => key, { locale: words.locale })),
}))
vi.mock("@/lib/views/collections-on", () => ({ collectionsOn: () => Promise.resolve(true) }))
vi.mock("@/lib/views/category-tiles", () => ({ subcategoryTiles: () => Promise.resolve([]) }))
vi.mock("@/lib/store-api/requests", () => ({
  allCategories: () => Promise.resolve([]),
  brandById: () =>
    Promise.resolve({
      brand: { id: "b_1", name: "Forge", description: "Text", description_html: "<p>Text</p>" },
    }),
  landingById: () =>
    Promise.resolve({
      landing: { id: "lp_1", title: "Red knives", html: "<p>Our red knives</p>" },
    }),
  collectionById: () =>
    Promise.resolve({ collection: { id: "pcol_1", title: "Summer", handle: "summer" } }),
}))
vi.mock("@/lib/store-api/extras", () => ({
  categoryDescription: () => Promise.resolve(null),
  collectionDetails: () =>
    Promise.resolve({
      description: "Yaz koleksiyonu",
      description_html: "<p>Yaz koleksiyonu</p>",
      image: {
        url: "https://cdn/summer.jpg",
        alt: "Yaz görseli",
        width: 10,
        height: 10,
        derivatives: null,
      },
    }),
}))

const { headingOf } = await import("../listing-heading")

const page = (entity_type: string) =>
  ({ type: "entity", path: "/x", entity_type, entity_id: "id_1" }) as Extract<
    Resolution,
    { type: "entity" }
  >

beforeEach(() => {
  words.locale = "tr"
})

describe("a listing's heading (docs/24 C8, K22)", () => {
  it("draws a collection's own text and picture alt in Turkish", async () => {
    const heading = await headingOf(page("product_collection"), true)
    expect(heading.text?.plain).toBe("Yaz koleksiyonu")
    expect(heading.image?.alt).toBe("Yaz görseli")
  })

  it("leaves a collection's Turkish text and alt out in English", async () => {
    words.locale = "en"
    const heading = await headingOf(page("product_collection"), true)
    expect(heading.title).toBe("Summer")
    expect(heading.text).toBeUndefined()
    expect(heading.image?.alt).toBe("Summer")
    expect(JSON.stringify(heading)).not.toMatch(/Yaz/)
  })

  it("takes a brand's and a landing page's words from their language reads", async () => {
    words.locale = "en"
    expect((await headingOf(page("brand"), true)).title).toBe("Forge")
    const landing = await headingOf(page("landing"), true)
    expect(landing.title).toBe("Red knives")
    expect(landing.description.join(" ")).toContain("Our red knives")
  })
})
