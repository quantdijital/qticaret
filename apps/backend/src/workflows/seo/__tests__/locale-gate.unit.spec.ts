import { CONTENT_MODULE } from "../../../modules/content"
import { URL_REGISTRY_MODULE } from "../../../modules/url-registry"
import { pagesWholeInDesign } from "../../storefront/layout-page-whole"
import { gatedPathsOf, recordModelOf, wholeIn, wholeRecordsIn } from "../locale-gate"

type Filter = Record<string, unknown>

const doc = (text: string) => ({ type: "doc", content: [{ type: "paragraph", text }] })

// Two posts: p_1's English row approved and whole, p_2's still a draft
const SOURCES = [
  { id: "p_1", kind: "post", title: "Bıçak bakımı", body: doc("Metin") },
  { id: "p_2", kind: "post", title: "Bileme", body: doc("Metin") },
  { id: "pg_1", kind: "page", title: "Hakkımızda", body: doc("Metin") },
  { id: "pg_2", kind: "page", title: "Kargo", body: doc("Metin") },
]
const ROWS = [
  {
    id: "r_1",
    source_id: "p_1",
    locale: "en",
    translation_status: "approved",
    title: "Knife care",
    body: doc("Text"),
  },
  {
    id: "r_2",
    source_id: "p_2",
    locale: "en",
    translation_status: "draft",
    title: "Sharpening",
    body: doc("Text"),
  },
  // Both pages' rows approved with a title (a page's text is its design's, no body asked)
  { id: "r_3", source_id: "pg_1", locale: "en", translation_status: "approved", title: "About" },
  { id: "r_4", source_id: "pg_2", locale: "en", translation_status: "approved", title: "Shipping" },
]
// pg_1's design page is whole in English; pg_2's is not (or has no entry of its own)
jest.mock("../../storefront/layout-page-whole", () => ({
  pagesWholeInDesign: jest.fn((_: unknown, ids: readonly string[]) =>
    Promise.resolve(new Set(ids.filter((id) => id === "pg_1")))
  ),
}))
const ENTRIES = [
  { entity_id: "p_1", locale: "tr", path: "/blog/bicak-bakimi" },
  { entity_id: "p_1", locale: "en", path: "/blog/knife-care" },
  { entity_id: "p_2", locale: "tr", path: "/blog/bileme" },
  { entity_id: "p_2", locale: "en", path: "/blog/sharpening" },
]

const list = (filter: Filter, rows: Record<string, unknown>[]) =>
  rows.filter((row) =>
    Object.entries(filter).every(([key, value]) => {
      const wanted = Array.isArray(value) ? value : [value]
      return wanted.includes(row[key])
    })
  )

// Blog archives and authors: t_1 and a_1 named in English with an English post, t_2 named
// with none there, t_3's row a draft; a_2 has an approved row but no English post
const TERMS = [
  { id: "t_1", kind: "category", name: "Bakım" },
  { id: "t_2", kind: "tag", name: "Çelik" },
  { id: "t_3", kind: "tag", name: "Bileme" },
]
const TERM_ROWS = [
  { id: "tr_1", source_id: "t_1", locale: "en", translation_status: "approved", name: "Care" },
  { id: "tr_2", source_id: "t_2", locale: "en", translation_status: "approved", name: "Steel" },
  { id: "tr_3", source_id: "t_3", locale: "en", translation_status: "draft", name: "Honing" },
]
const AUTHORS = [
  { id: "a_1", name: "Ayşe" },
  { id: "a_2", name: "Mehmet" },
]
const AUTHOR_ROWS = [
  { id: "ar_1", source_id: "a_1", locale: "en", translation_status: "approved", bio: null },
  { id: "ar_2", source_id: "a_2", locale: "en", translation_status: "approved", bio: null },
]
// Live posts counted in each language (`countPostsBy*`): Turkish counts every one
const COUNTS: Record<string, Record<string, number>> = {
  tr: { t_1: 2, t_2: 1, t_3: 1, a_1: 2, a_2: 1 },
  en: { t_1: 1, t_3: 1, a_1: 1 },
}
const counted = (ids: readonly string[] | null, locale: string | undefined) =>
  Object.entries(COUNTS[locale ?? "tr"] ?? {}).filter(([id]) => !ids || ids.includes(id))

function blogService(calls: { counts: number }) {
  const rowsOf = (sources: Filter[], rows: Filter[]) => (filter: Filter) =>
    Promise.resolve("id" in filter ? list({ id: filter["id"] }, sources) : list(filter, rows))
  return {
    listContentTerms: rowsOf(TERMS, TERM_ROWS),
    listContentAuthors: rowsOf(AUTHORS, AUTHOR_ROWS),
    countPostsByTerm: (ids: string[] | null, options: { locale?: string }) => {
      calls.counts += 1
      return Promise.resolve(
        counted(ids, options.locale).map(([term_id, count]) => ({ term_id, count }))
      )
    },
    countPostsByAuthor: (ids: string[] | null, options: { locale?: string }) => {
      calls.counts += 1
      return Promise.resolve(
        counted(ids, options.locale).map(([author_id, count]) => ({ author_id, count }))
      )
    },
  }
}

function containerWith() {
  const calls = { registry: 0, content: 0, counts: 0 }
  const services: Record<string, unknown> = {
    [URL_REGISTRY_MODULE]: {
      listUrlEntries: (filter: Filter) => {
        calls.registry += 1
        const rest = Object.fromEntries(
          Object.entries(filter).filter(([key]) => key !== "status" && key !== "entity_type")
        )
        return Promise.resolve(list(rest, ENTRIES))
      },
    },
    [CONTENT_MODULE]: {
      listContentEntries: (filter: Filter) => {
        calls.content += 1
        if ("id" in filter) {
          return Promise.resolve(list({ id: filter["id"] }, SOURCES))
        }
        return Promise.resolve(list(filter, ROWS))
      },
      ...blogService(calls),
    },
  }
  return { container: { resolve: (key: string) => services[key] as never }, calls }
}

const DRAWN = { en: ["post"] }

describe("records through the index gate (docs/24 C8)", () => {
  it("gives a whole, approved post its English path beside the Turkish one", async () => {
    const { container } = containerWith()
    const owner = { entity_type: "post", entity_id: "p_1" }
    await expect(gatedPathsOf(container, owner, ["en"], DRAWN)).resolves.toEqual({
      tr: "/blog/bicak-bakimi",
      en: "/blog/knife-care",
    })
  })

  it("leaves a draft translation's English path out (its page 404s, K10)", async () => {
    const { container } = containerWith()
    const owner = { entity_type: "post", entity_id: "p_2" }
    await expect(gatedPathsOf(container, owner, ["en"], DRAWN)).resolves.toEqual({
      tr: "/blog/bileme",
    })
  })

  it("reads nothing while the language is off or the storefront does not draw the kind", async () => {
    const { container, calls } = containerWith()
    const owner = { entity_type: "post", entity_id: "p_1" }
    await expect(gatedPathsOf(container, owner, [], DRAWN)).resolves.toEqual({})
    await expect(gatedPathsOf(container, owner, ["en"], { en: [] })).resolves.toEqual({})
    await expect(gatedPathsOf(container, owner, ["en"], { en: ["page"] })).resolves.toEqual({})
    expect(calls).toEqual({ registry: 0, content: 0, counts: 0 })
  })

  it("opens a blog archive named in English with a post open there (docs/24 C8)", async () => {
    const { container } = containerWith()
    expect(recordModelOf("post_category")).toBe("content_term")
    expect(recordModelOf("post_tag")).toBe("content_term")
    // t_2: named, but no post open in English; t_3: its row a draft
    await expect(
      wholeRecordsIn(container, "post_tag", ["t_1", "t_2", "t_3"], "en")
    ).resolves.toEqual(new Set(["t_1"]))
  })

  it("opens an author with an approved row and a post open in English", async () => {
    const { container, calls } = containerWith()
    expect(recordModelOf("post_author")).toBe("content_author")
    await expect(wholeRecordsIn(container, "post_author", ["a_1", "a_2"], "en")).resolves.toEqual(
      new Set(["a_1"])
    )
    expect(calls.counts).toBe(1)
  })

  it("counts no posts while no row is served", async () => {
    const { container, calls } = containerWith()
    await expect(wholeRecordsIn(container, "post_tag", ["t_3"], "en")).resolves.toEqual(new Set())
    expect(calls.counts).toBe(0)
  })

  it("opens a content page only when its row and its design are whole there (K22)", async () => {
    const { container } = containerWith()
    expect(recordModelOf("page")).toBe("content_entry")
    await expect(wholeRecordsIn(container, "page", ["pg_1", "pg_2"], "en")).resolves.toEqual(
      new Set(["pg_1"])
    )
    expect(pagesWholeInDesign).toHaveBeenLastCalledWith(container, ["pg_1", "pg_2"], "en")
  })

  it("keeps a kind without a checker closed", async () => {
    const { container } = containerWith()
    expect(recordModelOf("sale")).toBeNull()
    expect(recordModelOf("post")).toBe("content_entry")
    await expect(wholeRecordsIn(container, "sale", ["s_1"], "en")).resolves.toEqual(new Set())
  })

  it("maps each language to its whole records, Turkish's all without a query", async () => {
    const { container, calls } = containerWith()
    const map = await wholeIn(container, "post", ["p_1", "p_2"], ["tr", "en"])
    expect(map.get("tr")).toEqual(new Set(["p_1", "p_2"]))
    expect(map.get("en")).toEqual(new Set(["p_1"]))
    expect(calls.content).toBe(2)
  })
})
