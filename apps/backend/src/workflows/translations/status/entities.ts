import type { SeoEntityType } from "../../seo/entities"
import { corePart, productExtensionsOf, rowPart } from "./parts"
import type { TranslationPart } from "./parts"

/**
 * The records the panel translates (docs/24 §3 C6), named as the SEO
 * routes name them (their slug's owner in the URL registry): what their
 * list reads (the query entity, its name field, a kind) and the stores
 * their texts are kept in. A page exists in a language when every part is
 * complete and it has a slug there (adr/0089 §3, §5). SEO fields are all
 * optional (a template stands in), so they are no part. A model given
 * language rows later (a category's description document, C4 part 2) is
 * one more part here.
 */
export interface TranslationStatusEntity {
  entity: string
  /** The field naming a record in the panel's list. */
  label: string
  filters?: Readonly<Record<string, unknown>>
  parts: readonly TranslationPart[]
}

export const TRANSLATION_STATUS_ENTITIES = {
  product: {
    entity: "product",
    label: "title",
    parts: [corePart("product", "product"), rowPart("product_extension", productExtensionsOf)],
  },
  category: {
    entity: "product_category",
    label: "name",
    parts: [corePart("product_category", "product_category")],
  },
  collection: {
    entity: "product_collection",
    label: "title",
    parts: [corePart("product_collection", "product_collection")],
  },
  brand: { entity: "brand", label: "name", parts: [rowPart("brand")] },
  post: {
    entity: "content_entry",
    label: "title",
    filters: { kind: "post" },
    parts: [rowPart("content_entry")],
  },
  page: {
    entity: "content_entry",
    label: "title",
    filters: { kind: "page" },
    parts: [rowPart("content_entry")],
  },
  landing: { entity: "landing_page", label: "title", parts: [rowPart("landing_page")] },
} as const satisfies Partial<Record<SeoEntityType, TranslationStatusEntity>>

export type TranslationStatusType = keyof typeof TRANSLATION_STATUS_ENTITIES

export const TRANSLATION_STATUS_TYPES = Object.keys(
  TRANSLATION_STATUS_ENTITIES
) as TranslationStatusType[]

export const isTranslationStatusType = (value: unknown): value is TranslationStatusType =>
  typeof value === "string" && Object.hasOwn(TRANSLATION_STATUS_ENTITIES, value)
