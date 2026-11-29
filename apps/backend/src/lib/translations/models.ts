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
  /**
   * A blog post or content page (adr/0019): its title, text, own summary
   * and cover's alt text. `body_summary` and `word_count` are the
   * language's own, worked out from its text as it is saved. A content
   * page's text is the theme's (`content.page_text_in_editor`), so a page
   * needs its title only (`contentEntrySpec`).
   */
  content_entry: {
    fields: ["title", "body", "excerpt", "image_alt"],
    required: ["title", "body"],
  },
  /** A facet landing page (docs/13 §7): its title and own text. */
  landing_page: {
    fields: ["title", "body"],
    required: ["title", "body"],
  },
  /** A blog category or tag: its name and description (its handle is the registry's, C3). */
  content_term: {
    fields: ["name", "description", "description_doc"],
    required: ["name"],
  },
  /** A blog author: their title and bio; a person's name is not translated. */
  content_author: {
    fields: ["job_title", "bio"],
    required: [],
  },
  /**
   * A brand (F3.11): its name as written in the language and its
   * description; `description` is the document's plain text, written with it.
   */
  brand: {
    fields: ["name", "description", "description_doc"],
    required: ["name", "description_doc"],
  },
  /**
   * A product's own texts (adr/0055): long and short description, card
   * badge, and its add-ons' texts (`addon_texts`: labels, helps and choice
   * labels by id; the add-ons and their prices stay the source's, C4 part
   * 2). The add-on page measures its own completeness (`addonsInLanguage`).
   */
  product_extension: {
    fields: ["description_doc", "summary_doc", "badge", "addon_texts"],
    required: ["description_doc", "summary_doc"],
  },
  /** A collection's description and cover alt text (adr/0075). */
  collection_extension: {
    fields: ["description", "description_doc", "image_alt"],
    required: ["description_doc"],
  },
  /** A category's description document (adr/0075). */
  category_extension: {
    fields: ["description_doc"],
    required: ["description_doc"],
  },
  /** A category's cover alt text. */
  category_image: {
    fields: ["alt"],
    required: [],
  },
  /**
   * A storefront pop-up (adr/0080): its texts, picture alt and button,
   * whose link may lead to the language's own page. Where and when it
   * opens, its picture, campaign and counters stay the source's.
   */
  popup: {
    fields: ["title", "body", "image_alt", "button_label", "button_href"],
    required: ["title", "body", "button_label", "button_href"],
  },
  /**
   * A dated product's booking settings (adr/0076, adr/0078): its program's
   * texts (`ProgramTexts`: each step's label, title, text and picture alt,
   * in the source's order). Traveler fields and cancellation tiers hold no
   * text (a level, days and shares the storefront words itself); slots,
   * holds and bookings are never a language's.
   */
  bookable: {
    fields: ["program"],
    required: ["program"],
  },
} as const satisfies Record<string, TranslationModelSpec>

/**
 * A content entry's spec by its kind: a page's text is the theme's
 * (C5), so only its title is needed here; a post needs its text too.
 */
export const contentEntrySpec = (kind: string | null | undefined): TranslationModelSpec =>
  kind === "page"
    ? { fields: ["title", "excerpt", "image_alt"], required: ["title"] }
    : TRANSLATION_MODELS.content_entry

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
