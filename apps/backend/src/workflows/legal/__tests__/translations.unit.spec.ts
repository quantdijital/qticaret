import type { ContentDoc } from "../../../lib/content"
import { bodyHashOf } from "../documents"
import { translationValues } from "../save-translation"
import {
  LEGAL_GAPS_CACHE_MS,
  cachedLegalTranslationGaps,
  clearLegalGapsCache,
  englishLegalReady,
  legalTranslation,
  legalTranslationGaps,
  servedTranslation,
} from "../translations"

interface Row {
  id: string
  kind: string
  version: number
  status: string
  locale: string
  source_id: string | null
  translation_status: string
  title: string
  body: unknown
  body_hash: string | null
  published_at: Date | null
  updated_at: Date
}

const row = (fields: Partial<Row> & Pick<Row, "id" | "kind" | "version">): Row => ({
  status: "published",
  locale: "tr",
  source_id: null,
  translation_status: "approved",
  title: fields.id,
  body: { type: "doc", content: [] },
  body_hash: null,
  published_at: new Date("2026-11-29T10:00:00Z"),
  updated_at: new Date("2026-11-29T10:00:00Z"),
  ...fields,
})

const matches = (each: Row, filters: Record<string, unknown>) =>
  Object.entries(filters).every(([key, wanted]) => {
    const value = (each as unknown as Record<string, unknown>)[key]
    return Array.isArray(wanted) ? wanted.includes(value) : value === wanted
  })

/** The legal module as the readers use it, over rows in memory (lists as `listSourceRowsOnly` does). */
function containerWith(rows: Row[]) {
  const service = {
    listLegalDocuments: (filters: Record<string, unknown>, config: { take?: number } = {}) => {
      const named = "source_id" in filters || "locale" in filters
      const found = rows
        .filter((each) => matches(each, named ? filters : { ...filters, source_id: null }))
        .sort((a, b) => b.version - a.version)
      return Promise.resolve(config.take ? found.slice(0, config.take) : found)
    },
    versionOf: (kind: string, status: string) =>
      Promise.resolve(
        rows.find((each) => each.kind === kind && each.status === status && !each.source_id) ?? null
      ),
  }
  return { resolve: () => service } as never
}

const turkish = [
  row({ id: "ds1", kind: "distance_sales", version: 1, status: "retired" }),
  row({ id: "ds2", kind: "distance_sales", version: 2 }),
  row({ id: "pi1", kind: "pre_information", version: 1 }),
]
const en = (sourceId: string, kind: string, version: number, extra: Partial<Row> = {}) =>
  row({
    id: `${sourceId}_en`,
    kind,
    version,
    locale: "en",
    source_id: sourceId,
    status: "draft",
    ...extra,
  })

/** docs/24 E1: the English legal texts and the gate on selling abroad. */
describe("the English legal texts", () => {
  it("are served only as the approved row of the Turkish version in force", async () => {
    const container = containerWith([
      ...turkish,
      en("ds1", "distance_sales", 1),
      en("pi1", "pre_information", 1, { translation_status: "pending_review" }),
    ])

    // The English row is of the retired version: none for the one in force
    expect(await servedTranslation(container, "distance_sales", "en")).toBeNull()
    // Waiting for review: not served
    expect(await servedTranslation(container, "pre_information", "en")).toBeNull()
    expect(await legalTranslationGaps(container, "en")).toEqual([
      "pre_information",
      "distance_sales",
    ])
  })

  it("open the sale abroad once both order contracts are approved in English", async () => {
    const half = containerWith([...turkish, en("ds2", "distance_sales", 2)])
    const both = containerWith([
      ...turkish,
      en("ds2", "distance_sales", 2),
      en("pi1", "pre_information", 1),
    ])
    const nothingTurkish = containerWith([])

    expect(await englishLegalReady(half)).toBe(false)
    expect(await legalTranslationGaps(half, "en")).toEqual(["pre_information"])
    expect(await englishLegalReady(both)).toBe(true)
    expect(await englishLegalReady(nothingTurkish)).toBe(false)

    // The checkout's copy is kept a minute, and a legal write clears it (PR #550, M1)
    clearLegalGapsCache()
    let clock = 0
    const now = () => clock
    expect(await cachedLegalTranslationGaps(half, "en", now)).toEqual(["pre_information"])
    expect(await cachedLegalTranslationGaps(both, "en", now)).toEqual(["pre_information"])
    clock = LEGAL_GAPS_CACHE_MS
    expect(await cachedLegalTranslationGaps(both, "en", now)).toEqual([])
    expect(await cachedLegalTranslationGaps(half, "en", now)).toEqual([])
    clearLegalGapsCache()
    expect(await cachedLegalTranslationGaps(half, "en", now)).toEqual(["pre_information"])
    clearLegalGapsCache()
    const served = await servedTranslation(both, "distance_sales", "en")
    expect(served?.source.id).toBe("ds2")
    expect(served?.translation.id).toBe("ds2_en")
  })

  it("are read for the panel with the earlier version's text to start from", async () => {
    const container = containerWith([...turkish, en("ds1", "distance_sales", 1, { title: "Old" })])
    const read = await legalTranslation(container, "distance_sales", "en")

    expect(read.source).toMatchObject({ id: "ds2", version: 2 })
    expect(read.translation).toBeNull()
    expect(read.previous).toMatchObject({ version: 1, title: "Old" })
    expect(read.has_starter).toBe(true)
    expect((await legalTranslation(container, "cookie_policy", "en")).has_starter).toBe(false)
  })
})

describe("a person's save of an English text", () => {
  const body: ContentDoc = {
    type: "doc",
    content: [
      {
        type: "blockquote",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "DRAFT: This text is a starting draft translation." }],
          },
        ],
      },
      { type: "paragraph", content: [{ type: "text", text: "Seller: {mağaza_unvanı}" }] },
    ],
  }
  const input = {
    kind: "pre_information" as const,
    locale: "en",
    title: "Form",
    body,
    actor_id: "user_1",
  }
  const now = new Date("2026-11-29T12:00:00Z")

  it("is approved by default: the note removed, the text hashed, dated and signed", () => {
    const values = translationValues(input, now)

    expect(values.translation_status).toBe("approved")
    expect((values.body as unknown as ContentDoc).content).toHaveLength(1)
    expect(values.body_hash).toBe(bodyHashOf(values.body))
    expect(values).toMatchObject({ published_at: now, published_by: "user_1" })
  })

  it("kept a draft or sent for review: the note stays, nothing fixed", () => {
    for (const status of ["draft", "pending_review"] as const) {
      const values = translationValues({ ...input, translation_status: status }, now)
      expect(values.translation_status).toBe(status)
      expect((values.body as unknown as ContentDoc).content).toHaveLength(2)
      expect(values).toMatchObject({ body_hash: null, published_at: null, published_by: null })
    }
  })
})
