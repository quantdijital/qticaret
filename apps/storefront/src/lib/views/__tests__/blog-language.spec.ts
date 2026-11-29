import { beforeEach, describe, expect, it, vi } from "vitest"
import type {
  StoreContentAuthor,
  StoreContentSummary,
  StoreContentTerm,
  StoreContentTermSummary,
} from "@qticaret/types"

// The blog's links under /en (docs/24 C8, K10): each at its own English address, or left out

const api = vi.hoisted(() => ({ locale: "en", pathsOf: vi.fn() }))
vi.mock("@/lib/i18n/request", () => ({ requestLocale: () => Promise.resolve(api.locale) }))
vi.mock("@/lib/store-api/requests", () => ({ pathsOf: api.pathsOf }))

const { authorInLanguage, entryLinksInLanguage, postsInLanguage, termsInLanguage } =
  await import("../blog-language")

// What `/store/seo/paths` answers under /en: only records the index gate opened there
const OPEN: Record<string, Record<string, string>> = {
  post: { p_1: "/en/blog/knife-care" },
  post_category: { c_1: "/en/blog/category/care" },
  post_tag: { g_1: "/en/blog/tagged/steel" },
  post_author: { a_1: "/en/blog/author/ayse" },
}

const termOf = (id: string, name: string, path: string): StoreContentTerm => ({
  id,
  name,
  handle: id,
  path,
})

const post = (id: string): StoreContentSummary => ({
  id,
  kind: "post",
  title: "Knife care",
  handle: id,
  path: `/blog/${id}`,
  excerpt: "",
  image_url: null,
  image_alt: null,
  author_name: null,
  published_at: null,
  revised_at: null,
  reading_minutes: 1,
  category: termOf("c_2", "Closed", "/blog/kategori/kapali"),
  tags: [termOf("g_1", "Steel", "/blog/etiket/celik"), termOf("g_2", "Shut", "/blog/etiket/x")],
})

const author: StoreContentAuthor = {
  id: "a_1",
  name: "Ayşe",
  handle: "ayse",
  path: "/blog/yazar/ayse",
  job_title: null,
}

beforeEach(() => {
  vi.clearAllMocks()
  api.locale = "en"
  api.pathsOf.mockImplementation((type: string, ids: string[]) =>
    Promise.resolve(
      Object.fromEntries(ids.flatMap((id) => (OPEN[type]?.[id] ? [[id, OPEN[type][id]]] : [])))
    )
  )
})

describe("the blog's links under /en", () => {
  it("puts each post at its English address, leaving out one closed there and its closed terms", async () => {
    const shown = await postsInLanguage([post("p_1"), post("p_2")])
    expect(shown).toHaveLength(1)
    expect(shown[0]).toMatchObject({
      path: "/en/blog/knife-care",
      category: null,
      tags: [{ id: "g_1", path: "/en/blog/tagged/steel" }],
    })
  })

  it("keeps only the categories and tags with an archive there, at it", async () => {
    const terms: StoreContentTermSummary[] = [
      { ...termOf("c_1", "Care", "/blog/kategori/bakim"), kind: "category", post_count: 1 },
      { ...termOf("c_2", "Closed", "/blog/kategori/x"), kind: "category", post_count: 1 },
      { ...termOf("g_1", "Steel", "/blog/etiket/celik"), kind: "tag", post_count: 1 },
    ]
    await expect(termsInLanguage(terms)).resolves.toMatchObject([
      { id: "c_1", path: "/en/blog/category/care" },
      { id: "g_1", path: "/en/blog/tagged/steel" },
    ])
  })

  it("links a post's author to their English page, or drops the box when it is closed", async () => {
    const entry = { category: null, tags: [], author }
    await expect(entryLinksInLanguage(entry)).resolves.toMatchObject({
      author: { path: "/en/blog/author/ayse" },
    })
    await expect(authorInLanguage({ ...author, id: "a_2" })).resolves.toBeNull()
  })

  it("asks nothing in Turkish", async () => {
    api.locale = "tr"
    const entries = [post("p_1")]
    await expect(postsInLanguage(entries)).resolves.toBe(entries)
    await expect(authorInLanguage(author)).resolves.toBe(author)
    expect(api.pathsOf).not.toHaveBeenCalled()
  })
})
