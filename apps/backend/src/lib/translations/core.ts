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
