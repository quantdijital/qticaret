import { model } from "@medusajs/framework/utils"
import { LEGAL_KINDS } from "../../../lib/legal/tokens"
import { languageColumns } from "../../../lib/translations/dml"

export const LEGAL_STATUSES = ["draft", "published", "retired"] as const
export type LegalStatus = (typeof LEGAL_STATUSES)[number]

// A source row: the default language's version. Every one-per-kind key holds among them only.
const SOURCE = "source_id IS NULL AND deleted_at IS NULL"
// A language row; the same text as the migration's (Migration20261129233000)
const LANGUAGE = "source_id IS NOT NULL AND deleted_at IS NULL"

/**
 * A version of one of the shop's legal texts (F13.1, adr/0041 §1). A
 * published version is never changed again: editing opens a new draft,
 * publishing it retires the one before. One draft and one published
 * version per kind at a time. The body is a checked document (adr/0019)
 * with `{tokens}`; `body_hash` fixes what was published.
 *
 * Languages (docs/24 E1, adr/0089 §1): the Turkish row is the source and
 * keeps its lifecycle. Another language's text is a sibling row of one
 * Turkish version (`source_id`, same `kind` and `version`), one per
 * language; its own state is `translation_status`, and once approved its
 * `body_hash`, `published_at` and `published_by` fix what was approved.
 * Its `status` is not read. An approved row is never rewritten: an edit
 * is a second row beside it until approved, which retires (soft-deletes)
 * the one before (`workflows/legal/translation-write.ts`).
 */
export const LegalDocument = model
  .define("legal_document", {
    id: model.id({ prefix: "ldoc" }).primaryKey(),
    ...languageColumns(),
    source: model.belongsTo(() => LegalDocument, { mappedBy: "translations" }).nullable(),
    translations: model.hasMany(() => LegalDocument, { mappedBy: "source" }),
    kind: model.enum([...LEGAL_KINDS]),
    version: model.number(),
    status: model.enum([...LEGAL_STATUSES]).default("draft"),
    title: model.text(),
    body: model.json(),
    body_hash: model.text().nullable(),
    created_by: model.text().nullable(),
    published_at: model.dateTime().nullable(),
    published_by: model.text().nullable(),
  })
  .cascades({ delete: ["translations"] })
  .indexes([
    {
      name: "IDX_legal_document_kind_version_unique",
      on: ["kind", "version"],
      unique: true,
      where: SOURCE,
    },
    // Named: two unique indexes on `kind` would otherwise share one generated name
    {
      name: "IDX_legal_document_one_draft",
      on: ["kind"],
      unique: true,
      where: `status = 'draft' AND ${SOURCE}`,
    },
    {
      name: "IDX_legal_document_one_published",
      on: ["kind"],
      unique: true,
      where: `status = 'published' AND ${SOURCE}`,
    },
    // Per Turkish version and language: one approved text and one being written beside it
    {
      name: "IDX_legal_document_source_id_locale_approved",
      on: ["source_id", "locale"],
      unique: true,
      where: `${LANGUAGE} AND translation_status = 'approved'`,
    },
    {
      name: "IDX_legal_document_source_id_locale_working",
      on: ["source_id", "locale"],
      unique: true,
      where: `${LANGUAGE} AND translation_status <> 'approved'`,
    },
  ])
