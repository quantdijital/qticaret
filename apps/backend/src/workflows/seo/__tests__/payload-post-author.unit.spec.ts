import type { MedusaContainer } from "@medusajs/framework/types"
import { resolveSeoPayload } from "../../../lib/seo/resolve"
import type { SeoShop, SeoSubject } from "../../../lib/seo/resolve"
import { openPathIn } from "../locale-gate"
import { postAuthorIn } from "../payload-post-author"

let mockAuthorId: string | null = "auth_1"
let mockOpenPath: string | null = "/blog/author/ayse-yilmaz"

jest.mock("../payload-sources", () => ({
  rowOf: jest.fn(() => Promise.resolve({ id: "p_1", author_id: mockAuthorId })),
}))

jest.mock("../locale-gate", () => ({
  openPathIn: jest.fn(() => Promise.resolve(mockOpenPath)),
}))

const container = { resolve: jest.fn() } as unknown as MedusaContainer

// The Turkish post's author as `personOf` builds it: their Turkish page, title and bio
const PERSON = {
  name: "Ayşe Yılmaz",
  url: "/blog/yazar/ayse-yilmaz",
  jobTitle: "Bıçak ustası",
  image: "https://cdn.example.com/ayse.webp",
  description: "Yirmi yıldır bıçak biliyor.",
  sameAs: ["https://x.com/ayse"],
}

const shop: SeoShop = {
  name: "Demo",
  canonicalHost: "shop.example.com",
  indexing: true,
  titleTemplates: {
    product: "{ürün_adı} | {mağaza}",
    category: "{kategori} | {mağaza}",
    brand: "{marka} | {mağaza}",
    page: "{başlık} | {mağaza}",
    post: "{başlık} | Blog | {mağaza}",
    landing: "{başlık} | {mağaza}",
  },
  descriptionTemplates: { product: "" },
}

type PostAuthor = Awaited<ReturnType<typeof postAuthorIn>>

const post = (author: PostAuthor): SeoSubject => ({
  kind: "post",
  path: "/en/blog/knife-care",
  name: "Knife care",
  description: "How to care for a knife.",
  tokens: {},
  overrides: null,
  image: null,
  trail: [{ name: "Blog", path: "/en/blog" }],
  locale: "en",
  article: {
    type: "BlogPosting",
    headline: "Knife care",
    datePublished: "2026-11-01T10:00:00.000Z",
    dateModified: null,
    author,
    image: null,
  },
})

const personIn = (subject: SeoSubject) =>
  (resolveSeoPayload(subject, shop).jsonLd[0] as { author?: unknown }).author

beforeEach(() => {
  mockAuthorId = "auth_1"
  mockOpenPath = "/blog/author/ayse-yilmaz"
  jest.mocked(openPathIn).mockClear()
})

describe("a blog post's author in another language (adr/0060, docs/24 C8)", () => {
  it("links the author's page in the language while the gate holds it open", async () => {
    const author = await postAuthorIn(container, "p_1", PERSON, "en")
    expect(author).toEqual({
      name: "Ayşe Yılmaz",
      url: "/en/blog/author/ayse-yilmaz",
      image: "https://cdn.example.com/ayse.webp",
      sameAs: ["https://x.com/ayse"],
    })
    expect(openPathIn).toHaveBeenCalledWith(
      container,
      { entity_type: "post_author", entity_id: "auth_1" },
      "en"
    )
    expect(personIn(post(author))).toEqual({
      "@type": "Person",
      name: "Ayşe Yılmaz",
      url: "https://shop.example.com/en/blog/author/ayse-yilmaz",
      image: "https://cdn.example.com/ayse.webp",
      sameAs: ["https://x.com/ayse"],
    })
  })

  it("names the author alone while their page is closed there: no 404, no Turkish page", async () => {
    mockOpenPath = null
    const author = await postAuthorIn(container, "p_1", PERSON, "en")
    expect(author).toBe("Ayşe Yılmaz")
    expect(personIn(post(author))).toEqual({ "@type": "Person", name: "Ayşe Yılmaz" })
  })

  it("keeps a name-only author, and asks no gate for it", async () => {
    expect(await postAuthorIn(container, "p_1", "Eski Yazar", "en")).toBe("Eski Yazar")
    expect(await postAuthorIn(container, "p_1", null, "en")).toBeNull()
    expect(openPathIn).not.toHaveBeenCalled()
  })

  it("names the author alone when the post holds no author record", async () => {
    mockAuthorId = null
    expect(await postAuthorIn(container, "p_1", PERSON, "en")).toBe("Ayşe Yılmaz")
    expect(openPathIn).not.toHaveBeenCalled()
  })
})
