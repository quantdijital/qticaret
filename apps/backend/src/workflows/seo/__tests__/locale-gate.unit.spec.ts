import { CONTENT_MODULE } from "../../../modules/content"
import { URL_REGISTRY_MODULE } from "../../../modules/url-registry"
import { gatedPathsOf, recordModelOf, wholeIn, wholeRecordsIn } from "../locale-gate"

type Filter = Record<string, unknown>

const doc = (text: string) => ({ type: "doc", content: [{ type: "paragraph", text }] })

// Two posts: p_1's English row approved and whole, p_2's still a draft
const SOURCES = [
  { id: "p_1", kind: "post", title: "Bıçak bakımı", body: doc("Metin") },
  { id: "p_2", kind: "post", title: "Bileme", body: doc("Metin") },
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
]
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

function containerWith() {
  const calls = { registry: 0, content: 0 }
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
    expect(calls).toEqual({ registry: 0, content: 0 })
  })

  it("keeps a kind without a checker closed (blog archives until theirs)", async () => {
    const { container } = containerWith()
    expect(recordModelOf("post_category")).toBeNull()
    expect(recordModelOf("post")).toBe("content_entry")
    await expect(wholeRecordsIn(container, "post_category", ["t_1"], "en")).resolves.toEqual(
      new Set()
    )
  })

  it("maps each language to its whole records, Turkish's all without a query", async () => {
    const { container, calls } = containerWith()
    const map = await wholeIn(container, "post", ["p_1", "p_2"], ["tr", "en"])
    expect(map.get("tr")).toEqual(new Set(["p_1", "p_2"]))
    expect(map.get("en")).toEqual(new Set(["p_1"]))
    expect(calls.content).toBe(2)
  })
})
