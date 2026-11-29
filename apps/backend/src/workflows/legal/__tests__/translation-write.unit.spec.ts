import { copyableDocuments } from "../order-copies"
import { undoTranslation, writeTranslation } from "../translation-write"
import type { TranslationValues } from "../translation-write"
import type { LegalRow } from "../translations"
import { servedTranslation } from "../translations"

interface Row {
  id: string
  kind: string
  version: number
  status: string
  locale: string
  source_id: string | null
  translation_status: string
  title: string
  body: Record<string, unknown>
  body_hash: string | null
  published_at: Date | null
  published_by: string | null
  deleted_at: Date | null
}

const turkish: Row = {
  id: "ds2",
  kind: "distance_sales",
  version: 2,
  status: "published",
  locale: "tr",
  source_id: null,
  translation_status: "approved",
  title: "Mesafeli",
  body: {},
  body_hash: "h-tr",
  published_at: new Date(),
  published_by: "user_1",
  deleted_at: null,
}
const approvedEn: Row = {
  ...turkish,
  id: "ds2_en",
  locale: "en",
  source_id: "ds2",
  title: "Old words",
  body_hash: "h-old",
}

/** The legal module over rows in memory: what the write and the readers call. */
function moduleWith(initial: Row[]) {
  const rows = initial.map((each) => ({ ...each }))
  let next = 0
  const live = () => rows.filter((each) => !each.deleted_at)
  const service = {
    createLegalDocuments: (values: Partial<Row>) => {
      next += 1
      const row = { ...turkish, status: "draft", ...values, id: `new_${String(next)}` }
      rows.push(row)
      return Promise.resolve(row)
    },
    updateLegalDocuments: (values: Partial<Row> & { id: string }) => {
      const row = rows.find((each) => each.id === values.id)
      Object.assign(row ?? {}, values)
      return Promise.resolve(row)
    },
    softDeleteLegalDocuments: (ids: string[]) => {
      for (const row of rows.filter((each) => ids.includes(each.id))) {
        row.deleted_at = new Date()
      }
      return Promise.resolve()
    },
    restoreLegalDocuments: (ids: string[]) => {
      for (const row of rows.filter((each) => ids.includes(each.id))) {
        row.deleted_at = null
      }
      return Promise.resolve()
    },
    deleteLegalDocuments: (ids: string[]) => {
      for (const id of ids) {
        rows.splice(
          rows.findIndex((each) => each.id === id),
          1
        )
      }
      return Promise.resolve()
    },
    listLegalDocuments: (filters: Record<string, unknown>, config: { take?: number } = {}) => {
      const found = live().filter((each) =>
        Object.entries(filters).every(
          ([key, wanted]) => (each as unknown as Record<string, unknown>)[key] === wanted
        )
      )
      return Promise.resolve(config.take ? found.slice(0, config.take) : found)
    },
    versionOf: (kind: string, status: string) =>
      Promise.resolve(
        live().find((each) => each.kind === kind && each.status === status && !each.source_id) ??
          null
      ),
  }
  return { rows, live, service, container: { resolve: () => service } as never }
}

const values = (status: TranslationValues["translation_status"], hash: string | null) => ({
  title: "New words",
  body: { type: "doc" },
  translation_status: status,
  body_hash: hash,
  published_at: status === "approved" ? new Date() : null,
  published_by: status === "approved" ? "user_1" : null,
})
const create = {
  kind: "distance_sales" as const,
  version: 2,
  locale: "en",
  source_id: "ds2",
  created_by: "user_1",
}
const asRows = (rows: Row[]) => rows as unknown as LegalRow[]

/** PR #546 review: an approved English text is never rewritten in place. */
describe("editing an approved English text", () => {
  it("writes a new draft beside it; the approved one keeps being served", async () => {
    const shop = moduleWith([turkish, approvedEn])
    const current = { approved: asRows([approvedEn])[0] ?? null, working: null }

    const { undo } = await writeTranslation(
      shop.service as never,
      current,
      create,
      values("draft", null)
    )

    expect(shop.rows.find((each) => each.id === "ds2_en")).toMatchObject({
      title: "Old words",
      body_hash: "h-old",
      deleted_at: null,
    })
    expect(shop.live().filter((each) => each.source_id === "ds2")).toHaveLength(2)
    const served = await servedTranslation(shop.container, "distance_sales", "en")
    expect(served?.translation.id).toBe("ds2_en")
    expect(undo).toMatchObject({ created: "new_1", updated: null, retired: null })
  })

  it("approved, retires the one before; undone, everything comes back", async () => {
    const draft: Row = {
      ...approvedEn,
      id: "ds2_en_2",
      translation_status: "draft",
      body_hash: null,
    }
    const shop = moduleWith([turkish, approvedEn, draft])
    const current = {
      approved: asRows([approvedEn])[0] ?? null,
      working: asRows([draft])[0] ?? null,
    }

    const { undo } = await writeTranslation(
      shop.service as never,
      current,
      create,
      values("approved", "h-new")
    )

    // The old row is kept (soft-deleted), its text untouched, for the orders that accepted it
    expect(shop.rows.find((each) => each.id === "ds2_en")).toMatchObject({ body_hash: "h-old" })
    expect(shop.rows.find((each) => each.id === "ds2_en")?.deleted_at).not.toBeNull()
    expect(
      (await servedTranslation(shop.container, "distance_sales", "en"))?.translation
    ).toMatchObject({
      id: "ds2_en_2",
      body_hash: "h-new",
    })

    await undoTranslation(shop.service as never, undo)
    expect((await servedTranslation(shop.container, "distance_sales", "en"))?.translation.id).toBe(
      "ds2_en"
    )
    expect(shop.rows.find((each) => each.id === "ds2_en_2")).toMatchObject({
      translation_status: "draft",
      body_hash: null,
    })
  })
})

describe("an order's copy of a contract", () => {
  const accepted = [
    { document_id: "ds2_en", body_hash: "h-old" },
    { document_id: "pi1", body_hash: "h-pi" },
  ]
  const pi1: Row = { ...turkish, id: "pi1", kind: "pre_information", body_hash: "h-pi" }

  it("is the text accepted: same hash, approved (a retired row still counts)", () => {
    const retired = { ...approvedEn, deleted_at: new Date() }
    const { documents, refused } = copyableDocuments(accepted, asRows([retired, pi1]))

    expect(documents.map((each) => each.id)).toEqual(["ds2_en", "pi1"])
    expect(refused).toBe(0)
  })

  it("is refused when the row's text is not the one accepted or not approved", () => {
    const rewritten = { ...approvedEn, body_hash: "h-other" }
    const unapproved = { ...pi1, translation_status: "draft" }
    const { documents, refused } = copyableDocuments(accepted, asRows([rewritten, unapproved]))

    expect(documents).toEqual([])
    expect(refused).toBe(2)
  })
})
