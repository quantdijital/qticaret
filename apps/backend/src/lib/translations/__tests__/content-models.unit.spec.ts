import { readFileSync, readdirSync } from "fs"
import { join } from "path"
import { TRANSLATION_MODELS, contentEntrySpec, translationCompleteness } from "../index"
import type { TranslationModel } from "../index"
import { listSourceRowsOnly, sourceRowsOnly } from "../source-rows"

const MODULES = join(__dirname, "../../../modules")

/**
 * Each model with language rows (adr/0089, C2 and C4 part 1), by the module holding its table.
 * SEO fields ride their record's row; menus keep their words in their own
 * `storefront_menu_text` table (adr/0089 Ek C5), not in language rows.
 */
type LanguageRowModel = Exclude<
  TranslationModel,
  "seo_meta" | "storefront_menu" | "storefront_menu_item"
>
const TABLES: Record<LanguageRowModel, string> = {
  content_entry: "content",
  landing_page: "content",
  content_term: "content",
  content_author: "content",
  brand: "brands",
  product_extension: "catalog-extension",
  collection_extension: "catalog-extension",
  category_extension: "catalog-extension",
  category_image: "catalog-extension",
  popup: "popups",
  bookable: "booking",
}

interface SnapshotTable {
  name: string
  columns: Record<string, { nullable: boolean; default: string | null }>
  indexes: { keyName: string; primary: boolean; expression?: string }[]
  foreignKeys: Record<string, { columnNames: string[]; deleteRule: string }>
}

const snapshotOf = (module: string): { tables: SnapshotTable[] } =>
  JSON.parse(
    readFileSync(join(MODULES, module, "migrations", `.snapshot-${module}.json`), "utf8")
  ) as { tables: SnapshotTable[] }

const doc = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
})

describe("TRANSLATION_MODELS (C4 part 1)", () => {
  it.each(Object.keys(TABLES))("%s: required fields are translated fields", (model) => {
    const spec = TRANSLATION_MODELS[model as TranslationModel]
    expect(spec.fields.length).toBeGreaterThan(0)
    for (const field of spec.required) {
      expect(spec.fields).toContain(field)
    }
  })

  it("never translates structure, keys or links", () => {
    // A menu link's address is the language's own on purpose (adr/0089 Ek C5, menus)
    const all = Object.entries(TRANSLATION_MODELS)
      .filter(([model]) => model !== "storefront_menu_item")
      .flatMap(([, spec]) => [...spec.fields])
    for (const field of ["id", "handle", "kind", "status", "image_url", "url", "logo_url"]) {
      expect(all).not.toContain(field)
    }
    // A person's name stays as written
    expect(TRANSLATION_MODELS.content_author.fields).not.toContain("name")
  })

  it("a content page needs its title only; its text is the theme's", () => {
    expect(contentEntrySpec("page").required).toEqual(["title"])
    expect(contentEntrySpec("page").fields).not.toContain("body")
    expect(contentEntrySpec("post")).toBe(TRANSLATION_MODELS.content_entry)
  })

  it("a post is complete with its title and text, approved", () => {
    const source = { title: "Bıçak bakımı", body: doc("Metin"), excerpt: "Özet" }
    const spec = TRANSLATION_MODELS.content_entry
    expect(
      translationCompleteness(spec, source, {
        title: "Knife care",
        body: doc("Text"),
        translation_status: "approved",
      })
    ).toEqual({ required: 2, translated: 2, missing: [], complete: true })
    expect(
      translationCompleteness(spec, source, {
        title: "Knife care",
        body: { type: "doc", content: [] },
        translation_status: "approved",
      }).missing
    ).toEqual(["body"])
    expect(
      translationCompleteness(spec, source, {
        title: "Knife care",
        body: doc("Text"),
        translation_status: "pending_review",
      }).complete
    ).toBe(false)
  })

  it("a brand without a description document needs its name only", () => {
    const spec = TRANSLATION_MODELS.brand
    const plain = { name: "Victorinox", description_doc: null }
    expect(
      translationCompleteness(spec, plain, { name: "Victorinox", translation_status: "approved" })
    ).toEqual({ required: 1, translated: 1, missing: [], complete: true })
    const described = { name: "Victorinox", description_doc: doc("İsviçre") }
    expect(
      translationCompleteness(spec, described, {
        name: "Victorinox",
        translation_status: "approved",
      }).missing
    ).toEqual(["description_doc"])
  })

  it("a product's texts are needed where the Turkish has them", () => {
    const spec = TRANSLATION_MODELS.product_extension
    expect(
      translationCompleteness(
        spec,
        { description_doc: doc("Uzun"), summary_doc: null, badge: "Sınırlı" },
        { description_doc: doc("Long"), translation_status: "approved" }
      )
    ).toEqual({ required: 1, translated: 1, missing: [], complete: true })
  })
})

describe("sourceRowsOnly", () => {
  it("keeps a list to source rows unless it names language rows", () => {
    expect(sourceRowsOnly({ id: "x" })).toEqual({ id: "x", source_id: null })
    expect(sourceRowsOnly<Record<string, unknown> | undefined>(undefined)).toEqual({
      source_id: null,
    })
    expect(sourceRowsOnly({ source_id: "x", locale: "en" })).toEqual({
      source_id: "x",
      locale: "en",
    })
    expect(sourceRowsOnly({ locale: "en" })).toEqual({ locale: "en" })
  })

  it("wraps a service's list, listAndCount and retrieve methods", async () => {
    const seen: unknown[] = []
    // "src" is a source row, "lang" a language row hanging off it
    const rows = [
      { id: "src", source_id: null },
      { id: "lang", source_id: "src" },
    ]
    const service = {
      listThings: (filters: { id?: string; source_id?: string | null }) => {
        seen.push(filters)
        return Promise.resolve(
          rows.filter(
            (row) =>
              (filters.id === undefined || row.id === filters.id) &&
              (!("source_id" in filters) || row.source_id === filters.source_id)
          )
        )
      },
      listAndCountThings: (filters: unknown) => {
        seen.push(filters)
        return Promise.resolve([[], 0])
      },
      retrieveThing: (id: string) => Promise.resolve({ id }),
    }
    listSourceRowsOnly(service, [["Things", "Thing"]])
    await service.listThings({ source_id: "src" })
    await service.listAndCountThings({ status: "published" })
    expect(seen).toEqual([{ source_id: "src" }, { status: "published", source_id: null }])
    await expect(service.retrieveThing("src")).resolves.toEqual({ id: "src" })
    await expect(service.retrieveThing("lang")).rejects.toThrow("was not found")
    expect(() => {
      listSourceRowsOnly(service, [["Others", "Other"]])
    }).toThrow("listOthers")
  })
})

describe("language rows in the migration snapshots", () => {
  it.each(Object.entries(TABLES))("%s", (model, module) => {
    const table = snapshotOf(module).tables.find((each) => each.name === model)
    expect(table).toBeDefined()
    if (!table) {
      throw new Error(`${model} not in the snapshot`)
    }
    const { columns, indexes, foreignKeys } = table
    for (const field of TRANSLATION_MODELS[model as TranslationModel].fields) {
      expect(columns[field]).toBeDefined()
    }
    expect(columns["locale"]).toMatchObject({ nullable: false, default: "'tr'" })
    expect(columns["translation_status"]).toMatchObject({ nullable: false, default: "'approved'" })
    expect(columns["source_id"]).toMatchObject({ nullable: true })
    expect(foreignKeys[`${model}_source_id_foreign`]).toMatchObject({
      columnNames: ["source_id"],
      deleteRule: "cascade",
    })
    const unique = indexes.filter((each) => each.expression?.startsWith("CREATE UNIQUE"))
    expect(unique.map((each) => each.keyName)).toContain(`IDX_${model}_source_id_locale_unique`)
    // One-per-shop keys (handles, a category's row) count source rows only
    for (const each of unique) {
      if (each.keyName !== `IDX_${model}_source_id_locale_unique`) {
        expect(each.expression).toContain("WHERE source_id IS NULL AND deleted_at IS NULL")
      }
    }
  })

  it.each(Object.entries(TABLES))("%s has its migration", (model, module) => {
    const dir = join(MODULES, module, "migrations")
    const sql = readdirSync(dir)
      .filter((file) => /^Migration202611290[45]\d{4}\.ts$/.test(file))
      .map((file) => readFileSync(join(dir, file), "utf8"))
      .join("\n")
    expect(sql).toContain(`alter table if exists "${model}" add column if not exists "locale"`)
    expect(sql).toContain(`"IDX_${model}_source_id_locale_unique"`)
    expect(sql).toContain(`DELETE FROM "${model}" WHERE "source_id" IS NOT NULL`)
  })
})
