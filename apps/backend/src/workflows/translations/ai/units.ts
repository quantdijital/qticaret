import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { z } from "@medusajs/framework/zod"
import type { TranslationModel } from "../../../lib/translations"
import {
  AdminTranslateBrand,
  AdminTranslateContent,
  AdminTranslateLanding,
  AdminTranslateProduct,
} from "../../../api/http/translation-validators"
import type { SeoEntityType } from "../../seo/entities"

/**
 * What one page is made of in another language (docs/24 C7): the record's
 * own language row (adr/0089), its SEO row, and for Medusa's core records
 * their core texts (product title, category name; Medusa Translation, C1),
 * with the field its slug is suggested from. Category and collection
 * descriptions wait for their language rows (C4 part 2).
 */

export const AI_TRANSLATION_ENTITIES = [
  "product",
  "category",
  "collection",
  "brand",
  "page",
  "post",
  "landing",
] as const
export type AiTranslationEntity = (typeof AI_TRANSLATION_ENTITIES)[number]

export const isAiTranslationEntity = (value: unknown): value is AiTranslationEntity =>
  typeof value === "string" && (AI_TRANSLATION_ENTITIES as readonly string[]).includes(value)

/** Medusa's translation of a core record: its `reference` and the graph entity it reads. */
export interface CoreUnit {
  reference: string
  entity: string
  fields: readonly string[]
}

export interface TranslationUnit {
  /** Our language rows, when the record has them. */
  model: TranslationModel | null
  /**
   * The schema a person's language write of the model goes through
   * (api/http/translation-validators.ts): the AI's values take the same.
   */
  schema: z.ZodType | null
  /** Fields of the model the AI is not asked for: written from another (a brand's plain description). */
  derived: readonly string[]
  seo: SeoEntityType
  core: CoreUnit | null
  /** Where the slug suggestion's title comes from. */
  title: { part: "model" | "core"; field: string }
}

const content = (seo: SeoEntityType): TranslationUnit => ({
  model: "content_entry",
  schema: AdminTranslateContent,
  derived: [],
  seo,
  core: null,
  title: { part: "model", field: "title" },
})

export const TRANSLATION_UNITS: Readonly<Record<AiTranslationEntity, TranslationUnit>> = {
  product: {
    model: "product_extension",
    schema: AdminTranslateProduct,
    derived: [],
    seo: "product",
    core: { reference: "product", entity: "product", fields: ["title", "subtitle"] },
    title: { part: "core", field: "title" },
  },
  category: {
    model: null,
    schema: null,
    derived: [],
    seo: "category",
    core: { reference: "product_category", entity: "product_category", fields: ["name"] },
    title: { part: "core", field: "name" },
  },
  collection: {
    model: null,
    schema: null,
    derived: [],
    seo: "collection",
    core: { reference: "product_collection", entity: "product_collection", fields: ["title"] },
    title: { part: "core", field: "title" },
  },
  brand: {
    model: "brand",
    schema: AdminTranslateBrand,
    // The plain text is written from the document (`describedAs`)
    derived: ["description"],
    seo: "brand",
    core: null,
    title: { part: "model", field: "name" },
  },
  page: content("page"),
  post: content("post"),
  landing: {
    model: "landing_page",
    schema: AdminTranslateLanding,
    derived: [],
    seo: "landing",
    core: null,
    title: { part: "model", field: "title" },
  },
}

/**
 * The source (default language) row of the record's own model: the
 * record itself, or a product's extension row (none until its own texts
 * are first saved in Turkish).
 */
export async function modelSourceIdOf(
  container: Pick<MedusaContainer, "resolve">,
  entity: AiTranslationEntity,
  id: string
): Promise<string | null> {
  if (entity !== "product") {
    return id
  }
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product",
    fields: ["id", "product_extension.id"],
    filters: { id },
  })
  const product = data[0] as { product_extension?: { id: string } | null } | undefined
  return product?.product_extension?.id ?? null
}
