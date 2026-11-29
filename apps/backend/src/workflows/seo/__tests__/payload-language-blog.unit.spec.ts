import type { MedusaContainer } from "@medusajs/framework/types"
import { resolveSeoPayload } from "../../../lib/seo/resolve"
import type { SeoShop, SeoSubject } from "../../../lib/seo/resolve"
import { CONTENT_MODULE } from "../../../modules/content"
import { authorInLanguage, termInLanguage } from "../payload-language-blog"

// Served rows by model: a term's English name, an author's title and bio, posts' titles
const mockServed = {
  content_term: { name: "Care", description: null },
  content_author: { job_title: "Bladesmith", bio: "Forges knives.\n\nTeaches." },
  content_entry: { title: "Knife care" },
}
let mockTermServed: Record<string, unknown> | null = mockServed.content_term
let mockEnglishPosts = 1

jest.mock("../../translations/store-reads", () => ({
  servedTranslations: jest.fn(
    (_c: unknown, model: keyof typeof mockServed, sources: { id: string }[]) =>
      Promise.resolve(
        new Map(
          sources.flatMap((source) => {
            const row = model === "content_term" ? mockTermServed : mockServed[model]
            return row ? [[source.id, row] as const] : []
          })
        )
      )
  ),
  approvedSourceIds: jest.fn(() => Promise.resolve(["p_1"])),
}))

jest.mock("../../content/term-reads", () => ({
  livePostsUnder: jest.fn(() =>
    Promise.resolve({ ids: mockEnglishPosts > 0 ? ["p_1"] : [], count: mockEnglishPosts })
  ),
}))

jest.mock("../../content/author-reads", () => ({
  authorPostCounts: jest.fn((_c: unknown, ids: string[]) =>
    Promise.resolve(new Map(ids.map((id) => [id, mockEnglishPosts])))
  ),
}))

jest.mock("../payload-language", () => ({
  overridesIn: jest.fn((_c: unknown, source: { robots_override: string | null } | null) =>
    Promise.resolve(
      source && {
        seo_title: null,
        seo_description: null,
        og_image_alt: null,
        canonical_override: null,
        robots_override: source.robots_override,
      }
    )
  ),
}))

const container = {
  resolve: (key: string) =>
    key === CONTENT_MODULE
      ? { listContentEntries: () => Promise.resolve([{ id: "p_1" }]) }
      : undefined,
} as unknown as MedusaContainer

const OWN = {
  seo_title: null,
  seo_description: null,
  og_image_alt: null,
  canonical_override: null,
  robots_override: null,
}

const turkish = (kind: SeoSubject["kind"]): SeoSubject => ({
  kind,
  path: "/en/blog/x",
  name: kind === "post_author" ? "Ayşe Usta" : "Bakım",
  description: "Bakım yazıları: Bıçak bakımı.",
  tokens: {},
  overrides: OWN,
  image: { url: "https://cdn/x.jpg", alt: "Bakım" },
  trail: [{ name: "Blog", path: "/blog" }],
  profile:
    kind === "post_author"
      ? {
          person: {
            name: "Ayşe Usta",
            url: "/blog/yazar/ayse",
            jobTitle: "Bıçak ustası",
            image: null,
            description: "Türkçe biyografi.",
            sameAs: [],
          },
          dateModified: null,
        }
      : undefined,
})

const SHOP = {
  name: "Demo",
  canonicalHost: "demo.test",
  indexing: true,
  titleTemplates: {
    product: "{ürün_adı} Modelleri | {mağaza}",
    category: "{kategori} Modelleri ve Fiyatları | {mağaza}",
    brand: "{marka} | {mağaza}",
    page: "{başlık} | {mağaza}",
    post: "{başlık} Yazısı | {mağaza}",
    landing: "{başlık} | {mağaza}",
  },
  descriptionTemplates: { product: "" },
} as unknown as SeoShop

beforeEach(() => {
  mockTermServed = mockServed.content_term
  mockEnglishPosts = 1
})

describe("a blog archive in English (docs/24 C8, K22)", () => {
  it("is named and described by its English row and posts, under the English blog", async () => {
    const subject = await termInLanguage(container, turkish("post_category"), "t_1", "en")
    expect(subject).toMatchObject({
      name: "Care",
      description: "Posts in Care: Knife care.",
      image: { alt: "Care" },
      trail: [{ name: "Blog", path: "/en/blog" }],
    })
    expect(subject.overrides?.robots_override).toBeNull()
    // Titled from its name alone, never the shop's Turkish post template
    const payload = resolveSeoPayload({ ...subject, locale: "en", alternates: { en: "/x" } }, SHOP)
    expect(payload.title).toBe("Care | Demo")
  })

  it("says a tag's posts are tagged, and keeps its own text first", async () => {
    mockTermServed = { name: "Steel", description: "All about steel." }
    const subject = await termInLanguage(container, turkish("post_tag"), "t_2", "en")
    expect(subject.description).toBe("All about steel.")
    mockTermServed = { name: "Steel", description: null }
    const bare = await termInLanguage(container, turkish("post_tag"), "t_2", "en")
    expect(bare.description).toBe("Posts tagged Steel: Knife care.")
  })

  it("keeps no Turkish word when its row is gone, and is noindex with no post there", async () => {
    mockTermServed = null
    mockEnglishPosts = 0
    const subject = await termInLanguage(container, turkish("post_category"), "t_1", "en")
    expect(subject.name).toBe("")
    expect(subject.description).toBe("")
    expect(subject.overrides?.robots_override).toBe("noindex_follow")
  })
})

describe("an author's page in English", () => {
  it("keeps their name, takes their title and bio from the English row", async () => {
    const subject = await authorInLanguage(container, turkish("post_author"), "a_1", "en")
    expect(subject.name).toBe("Ayşe Usta")
    expect(subject.description).toBe("Forges knives. Teaches.")
    expect(subject.trail).toEqual([{ name: "Blog", path: "/en/blog" }])
    expect(subject.profile?.person).toMatchObject({
      name: "Ayşe Usta",
      url: "/en/blog/x",
      jobTitle: "Bladesmith",
      description: "Forges knives.",
    })
  })

  it("is described by their English posts without a bio, and shows no Turkish title", async () => {
    const before = mockServed.content_author
    mockServed.content_author = { job_title: null, bio: null } as never
    const subject = await authorInLanguage(container, turkish("post_author"), "a_1", "en")
    mockServed.content_author = before
    expect(subject.description).toBe("Posts by Ayşe Usta: Knife care.")
    expect(subject.profile?.person.jobTitle).toBeNull()
    expect(subject.profile?.person.description).toBeNull()
  })
})
