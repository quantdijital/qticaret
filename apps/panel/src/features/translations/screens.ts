import type { CoreReference, TranslationType } from "@/features/translations/api"

/**
 * What each edit screen translates (docs/24 §3 C6, adr/0089 §3): its
 * stores of text and their fields, in the order the form shows them. A
 * store given language rows later (a category's description document, a
 * collection's text; C4 part 2) is one more part here; the form, the
 * badge and the list follow.
 */

/** How a field is written: one line, a few lines, a rich text, a short rich text. */
export type FieldInput = "line" | "text" | "doc" | "shortDoc"

export interface TranslationField {
  /** The stored field's name; its label is `translations.fields.<key>`. */
  key: string
  input: FieldInput
  /** Pictures and cards in a rich text (a post's body); off for descriptions. */
  media?: boolean
}

export type TranslationPart =
  | { kind: "core"; reference: CoreReference; fields: readonly TranslationField[] }
  | { kind: "row"; url: (id: string) => string; fields: readonly TranslationField[] }

export interface TranslationScreen {
  type: TranslationType
  parts: readonly TranslationPart[]
}

const line = (key: string): TranslationField => ({ key, input: "line" })

export const TRANSLATION_SCREENS: Record<TranslationType, TranslationScreen> = {
  product: {
    type: "product",
    parts: [
      { kind: "core", reference: "product", fields: [line("title"), line("subtitle")] },
      {
        kind: "row",
        url: (id) => `/admin/products/${id}/catalog`,
        fields: [
          { key: "description_doc", input: "doc" },
          { key: "summary_doc", input: "shortDoc" },
          line("badge"),
        ],
      },
    ],
  },
  category: {
    type: "category",
    parts: [
      {
        kind: "core",
        reference: "product_category",
        fields: [line("name"), { key: "description", input: "text" }],
      },
    ],
  },
  collection: {
    type: "collection",
    parts: [{ kind: "core", reference: "product_collection", fields: [line("title")] }],
  },
  brand: {
    type: "brand",
    parts: [
      {
        kind: "row",
        url: (id) => `/admin/brands/${id}`,
        fields: [line("name"), { key: "description_doc", input: "doc" }],
      },
    ],
  },
  post: {
    type: "post",
    parts: [
      {
        kind: "row",
        url: (id) => `/admin/content/${id}`,
        fields: [
          line("title"),
          { key: "body", input: "doc", media: true },
          { key: "excerpt", input: "text" },
          line("image_alt"),
        ],
      },
    ],
  },
  // A content page's text is the theme's (C5): its title, summary and cover text here
  page: {
    type: "page",
    parts: [
      {
        kind: "row",
        url: (id) => `/admin/content/${id}`,
        fields: [line("title"), { key: "excerpt", input: "text" }, line("image_alt")],
      },
    ],
  },
  landing: {
    type: "landing",
    parts: [
      {
        kind: "row",
        url: (id) => `/admin/landings/${id}`,
        fields: [line("title"), { key: "body", input: "doc", media: true }],
      },
    ],
  },
}

/** The field the slug suggestion is made from: the screen's first line. */
export const titleFieldOf = (screen: TranslationScreen): string =>
  screen.parts[0]?.fields[0]?.key ?? "title"
