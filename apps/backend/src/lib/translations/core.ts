import { DESCRIPTION_TEXT_MAX } from "../catalog/description"
import { isCleanText } from "../security/text"
import type { TranslationModelSpec } from "./models"

/**
 * What Medusa's own entities translate (docs/24 §2.1, adr/0089 §2): the
 * `translation` row's `translations` map per reference, and of those the
 * fields a page needs in a language (where the source has them). A
 * product's `description` is the plain text of its document (adr/0055),
 * which the extension's `description_doc` already requires; its subtitle
 * and material are left out of the page when missing. A Medusa row has no
 * review state: a person wrote it, so it counts as approved.
 */
export const CORE_TRANSLATION_MODELS = {
  product: {
    fields: ["title", "subtitle", "description", "material"],
    required: ["title"],
  },
  product_category: {
    fields: ["name", "description"],
    required: ["name"],
  },
  product_collection: {
    fields: ["title"],
    required: ["title"],
  },
} as const satisfies Record<string, TranslationModelSpec>

export type CoreTranslationReference = keyof typeof CORE_TRANSLATION_MODELS

// A name, title or subtitle: one line, as long as a page title can sensibly be
const LINE_MAX = 255
// Fields a translation row holds at most (Medusa's widest core entity has four)
const FIELDS_MAX = 20
// The multi-line field: a product's or category's plain description (adr/0055)
const MULTILINE: ReadonlySet<string> = new Set(["description"])

/** Whether one translated value is text a page may show: clean, within its length. */
export function isCoreTranslationValue(field: string, value: unknown): boolean {
  if (value === null) {
    return true
  }
  if (typeof value !== "string") {
    return false
  }
  if (MULTILINE.has(field)) {
    return value.length <= DESCRIPTION_TEXT_MAX && isCleanText(value.replace(/\r?\n/g, " "), true)
  }
  return value.length <= LINE_MAX && isCleanText(value)
}

/**
 * The first entry of a Medusa translation write (`create`/`update` of
 * `/admin/translations/batch`) whose values are not clean text within
 * their sizes, by its field; null when all are. Medusa checks only their
 * shape; these values reach pages, structured data and feeds in the language.
 */
export function invalidCoreTranslationField(entries: unknown): string | null {
  if (!Array.isArray(entries)) {
    return null
  }
  for (const entry of entries) {
    if (entry === null || typeof entry !== "object" || !("translations" in entry)) {
      continue
    }
    const values = (entry as { translations?: unknown }).translations
    if (values === undefined) {
      continue
    }
    if (values === null || typeof values !== "object" || Array.isArray(values)) {
      return "translations"
    }
    const fields = Object.entries(values as Record<string, unknown>)
    if (fields.length > FIELDS_MAX) {
      return "translations"
    }
    const bad = fields.find(([field, value]) => !isCoreTranslationValue(field, value))
    if (bad) {
      return bad[0]
    }
  }
  return null
}
