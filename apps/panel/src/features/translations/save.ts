import type { JSONContent } from "@tiptap/react"
import { docText } from "@/features/content/doc-text"
import { sameDoc } from "@/features/content/editor/normalize"
import {
  saveCoreTranslation,
  saveLocaleSlug,
  saveRowTranslation,
  saveSeoTranslation,
} from "@/features/translations/api"
import type { ReviewState, RowTranslation, TranslationType } from "@/features/translations/api"
import type { TranslationPart } from "@/features/translations/screens"

/** A part's stored language values: Medusa's map, or our row's fields with its review state. */
export type PartStored =
  | { kind: "core"; id: string | null; values: Record<string, unknown> }
  | { kind: "row"; exists: boolean; values: Record<string, unknown>; status: ReviewState | null }

export const fieldKey = (part: number, field: string) => `${part}.${field}`

const isDoc = (value: unknown): value is JSONContent =>
  typeof value === "object" && value !== null && (value as JSONContent).type === "doc"

/** Whether a typed value differs from the stored one (a document by its content). */
export function changed(stored: unknown, value: unknown): boolean {
  if (isDoc(stored) || isDoc(value)) {
    if (!isDoc(stored) || !isDoc(value)) {
      return isDoc(value) ? docText(value) !== "" : docText(stored as JSONContent) !== ""
    }
    return !sameDoc(stored, value)
  }
  return (stored ?? "") !== (value ?? "")
}

export interface TranslationWrite {
  type: TranslationType
  id: string
  locale: string
  parts: readonly TranslationPart[]
  stored: readonly PartStored[]
  /** Typed values by `fieldKey`; only those that differ are written. */
  draft: Readonly<Record<string, unknown>>
  /** The review state asked for our rows: a person's save is approved unless left a draft. */
  status: ReviewState
  seo: Readonly<Record<string, string | null>>
  slug: string | null
}

/** A product's Medusa description is its document's plain text, as the Turkish save writes it. */
const PLAIN_FROM_DOC: Readonly<Record<string, string>> = { description: "description_doc" }

/**
 * Writes what changed, store by store (docs/24 §3 C6): Medusa's map
 * merged over its row, our rows with the review state, the SEO fields'
 * language row, then the slug. A store that fails stops the save; those
 * before it are kept (each is its own record, as the Turkish cards are).
 */
export async function writeTranslation(write: TranslationWrite): Promise<void> {
  const { id, locale } = write
  const docsByField = new Map<string, unknown>()
  write.parts.forEach((part, index) => {
    for (const field of part.fields) {
      const key = fieldKey(index, field.key)
      if (key in write.draft) {
        docsByField.set(field.key, write.draft[key])
      }
    }
  })
  for (const [index, part] of write.parts.entries()) {
    const stored = write.stored[index]
    if (!stored) {
      continue
    }
    const values: Record<string, unknown> = {}
    for (const field of part.fields) {
      const key = fieldKey(index, field.key)
      if (key in write.draft && changed(stored.values[field.key], write.draft[key])) {
        values[field.key] = write.draft[key]
      }
    }
    if (part.kind === "core" && stored.kind === "core") {
      if (part.reference === "product") {
        for (const [plain, doc] of Object.entries(PLAIN_FROM_DOC)) {
          const typed = docsByField.get(doc)
          if (isDoc(typed)) {
            values[plain] = docText(typed)
          }
        }
      }
      if (Object.keys(values).length > 0) {
        await saveCoreTranslation(
          part.reference,
          id,
          locale,
          stored.id ? { id: stored.id, translations: stored.values } : null,
          values
        )
      }
    }
    if (part.kind === "row" && stored.kind === "row") {
      const statusMoved = stored.exists && stored.status !== write.status
      if (Object.keys(values).length > 0 || statusMoved) {
        await saveRowTranslation(part.url(id), locale, {
          ...values,
          translation_status: write.status,
        })
      }
    }
  }
  if (Object.keys(write.seo).length > 0) {
    await saveSeoTranslation(write.type, id, locale, write.seo)
  }
  if (write.slug !== null && write.slug.trim() !== "") {
    await saveLocaleSlug(write.type, id, locale, write.slug.trim())
  }
}

/** A row part's stored values from its language read. */
export const rowStored = (read: RowTranslation | undefined): PartStored => ({
  kind: "row",
  exists: read?.translation_status !== null && read?.translation_status !== undefined,
  values: read?.translation ?? {},
  status: read?.translation_status ?? null,
})
