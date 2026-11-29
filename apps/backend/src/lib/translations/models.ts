/**
 * What each of our models translates (adr/0089 §3): the fields a language
 * row carries, and those of them a page needs before it is published in
 * that language. A required field counts only where the source (default
 * language) row has it. The PR that gives a model its language rows adds
 * it here (C4, C5); the ADR's table is the rule.
 */
export interface TranslationModelSpec {
  /** Fields a language row carries; everything else stays on the source row. */
  fields: readonly string[]
  /** Of `fields`, those needed (where the source has them) for the page to exist in a language. */
  required: readonly string[]
}

export const TRANSLATION_MODELS = {
  /**
   * A page's SEO overrides (adr/0015): all optional, an empty one falls
   * back to the language's template over the language's own texts.
   * Canonical, robots and the share image file stay on the source row.
   */
  seo_meta: {
    fields: ["seo_title", "seo_description", "focus_keyword", "og_image_alt"],
    required: [],
  },
  /**
   * A menu's title (adr/0089 Ek C5, menus): a footer column's heading, so
   * needed there; the header's and top row's titles do not show.
   */
  storefront_menu: {
    fields: ["title"],
    required: ["title"],
  },
  /**
   * A menu link's label and, for an address link, its address. The label is
   * needed on every link but a storefront page left to its own name: a
   * record's name is the default language's (`lib/storefront/menu-texts.ts`).
   */
  storefront_menu_item: {
    fields: ["label", "url"],
    required: ["label", "url"],
  },
} as const satisfies Record<string, TranslationModelSpec>

export type TranslationModel = keyof typeof TRANSLATION_MODELS

/** The fields `model` translates. */
export const translatedFieldsOf = (model: TranslationModel): readonly string[] =>
  TRANSLATION_MODELS[model].fields

/** Whether `field` is one `model` translates (the rest belong to the source row). */
export const isTranslatedField = (model: TranslationModel, field: string): boolean =>
  TRANSLATION_MODELS[model].fields.includes(field as never)

/**
 * A row's translated fields only, each present (null when the row has
 * none): what a language answer is made of. Never filled from the source.
 */
export function translationFieldsOf<F extends string>(
  model: TranslationModel,
  row: Partial<Record<F, unknown>> | null | undefined
): Record<string, unknown> {
  return Object.fromEntries(
    TRANSLATION_MODELS[model].fields.map((field) => [
      field,
      (row as Record<string, unknown> | null | undefined)?.[field] ?? null,
    ])
  )
}
