import type { MedusaContainer } from "@medusajs/framework/types"
import { EMPTY_DOC, docStats, summaryOf } from "../../lib/content"
import { hasText } from "../../lib/content/plain"
import type { ContentDoc } from "../../lib/content"
import { ValidationError } from "../../lib/errors"
import { contentEntrySpec } from "../../lib/translations"
import type { TranslationModel } from "../../lib/translations"
import { BRANDS_MODULE } from "../../modules/brands"
import type { BrandRecord } from "../../modules/brands/service"
import { CATALOG_EXTENSION_MODULE } from "../../modules/catalog-extension"
import { CONTENT_MODULE } from "../../modules/content"
import { describedAs, nameOf } from "../brands/rules"
import { CONTENT_LIMITS, assertCards, bodyOf, lineOf, mediaOf, optional } from "../content/rules"
import type { TranslationTarget } from "./target"
import { addonTextMapOf } from "../../lib/catalog/addons/text-map"
import type { AddonTextMap } from "../../lib/catalog/addons/text-map"
import { productAddonsOfExtension } from "./product-addons"
import {
  CATEGORY_EXTENSION,
  CATEGORY_IMAGE,
  COLLECTION_EXTENSION,
  CONTENT_AUTHOR,
  CONTENT_TERM,
} from "./targets-listing"
import { BOOKABLE, POPUP } from "./targets-marketing"

// The body's opening kept for lists and descriptions, as the Turkish save keeps it
const SUMMARY_LENGTH = 300

const has = (values: Record<string, unknown>, key: string): boolean => values[key] !== undefined

const textOf = (value: unknown): string => (typeof value === "string" ? value : "")

/** A title as the Turkish save checks it: one clean line, not empty. */
function titleOf(raw: unknown): string {
  const title = lineOf(
    typeof raw === "string" ? raw : "",
    CONTENT_LIMITS.title,
    "content.title_invalid"
  )
  if (title === "") {
    throw new ValidationError("content.title_invalid", { field: "title" })
  }
  return title
}

/**
 * A text document in the language, checked as the Turkish save checks it
 * (shape, tokens, cards, the shop's own pictures), with the language's own
 * opening and word count.
 */
async function bodyColumns(container: MedusaContainer, raw: unknown) {
  const body: ContentDoc = bodyOf(raw)
  await assertCards(container, body)
  const stats = docStats(body)
  await mediaOf(
    container,
    stats.images.map((image) => image.src),
    "body"
  )
  return { body, body_summary: summaryOf(stats.text, SUMMARY_LENGTH), word_count: stats.words }
}

/** A blog post's or content page's language row (adr/0019). */
const CONTENT_ENTRY: TranslationTarget = {
  model: "content_entry",
  module: CONTENT_MODULE,
  plural: "ContentEntries",
  unknown: "content.unknown",
  // Non-null structure; the handle's index counts source rows only
  carry: ["kind", "handle"],
  spec: (source) => contentEntrySpec(source["kind"] as string),
  prepare: async (container, values, { row }) => ({
    ...(has(values, "title") || !row ? { title: titleOf(values["title"] ?? "") } : {}),
    ...(has(values, "body")
      ? await bodyColumns(container, values["body"])
      : row
        ? {}
        : { body: EMPTY_DOC }),
    ...(has(values, "excerpt")
      ? {
          excerpt: optional(
            values["excerpt"] as string | null,
            CONTENT_LIMITS.excerpt,
            "content.excerpt_invalid"
          ),
        }
      : {}),
    ...(has(values, "image_alt")
      ? {
          image_alt: optional(
            values["image_alt"] as string | null,
            CONTENT_LIMITS.imageAlt,
            "content.image_alt_invalid"
          ),
        }
      : {}),
  }),
}

/** A facet landing page's language row (docs/13 §7); its originality is the source's. */
const LANDING_PAGE: TranslationTarget = {
  model: "landing_page",
  module: CONTENT_MODULE,
  plural: "LandingPages",
  unknown: "content.landing_unknown",
  carry: ["category_id", "facet_kind", "facet_key", "facet_value", "handle"],
  prepare: async (container, values, { row }) => ({
    ...(row ? {} : { fingerprint: [] }),
    ...(has(values, "title") || !row ? { title: titleOf(values["title"] ?? "") } : {}),
    ...(has(values, "body")
      ? await bodyColumns(container, values["body"])
      : row
        ? {}
        : { body: EMPTY_DOC }),
  }),
}

/** A brand's language row (F3.11): its name and description as the Turkish save checks them. */
const BRAND: TranslationTarget = {
  model: "brand",
  module: BRANDS_MODULE,
  plural: "Brands",
  unknown: "brands.unknown",
  carry: ["handle"],
  prepare: (_container, values, { row }) =>
    Promise.resolve({
      ...(has(values, "name") || !row ? { name: nameOf(textOf(values["name"])) } : {}),
      ...(has(values, "description") || has(values, "description_doc")
        ? describedAs(values, row as unknown as BrandRecord | null)
        : {}),
    }),
}

/**
 * A product's own texts in the language (adr/0055), already shaped by
 * the route's schemas; a document without text is kept as none.
 */
const PRODUCT_EXTENSION: TranslationTarget = {
  model: "product_extension",
  module: CATALOG_EXTENSION_MODULE,
  plural: "ProductExtensions",
  unknown: "catalog.product_unknown",
  carry: [],
  prepare: async (container, values, { source }) => {
    const doc = (key: string) => {
      const value = values[key] as ContentDoc | null
      return value && hasText(value) ? value : null
    }
    return {
      ...(has(values, "description_doc") ? { description_doc: doc("description_doc") } : {}),
      ...(has(values, "summary_doc") ? { summary_doc: doc("summary_doc") } : {}),
      ...(has(values, "badge") ? { badge: values["badge"] ?? null } : {}),
      // Held to the product's add-ons now (its own and its templates'); never a price
      ...(has(values, "addon_texts")
        ? {
            addon_texts: values["addon_texts"]
              ? addonTextMapOf(
                  await productAddonsOfExtension(container, source.id),
                  values["addon_texts"] as AddonTextMap
                )
              : null,
          }
        : {}),
    }
  },
}

const TARGETS: Partial<Record<TranslationModel, TranslationTarget>> = {
  content_entry: CONTENT_ENTRY,
  landing_page: LANDING_PAGE,
  brand: BRAND,
  product_extension: PRODUCT_EXTENSION,
  content_term: CONTENT_TERM,
  content_author: CONTENT_AUTHOR,
  collection_extension: COLLECTION_EXTENSION,
  category_extension: CATEGORY_EXTENSION,
  category_image: CATEGORY_IMAGE,
  popup: POPUP,
  bookable: BOOKABLE,
}

/** Whether a model's language rows can be written and read yet (C4 part 2 adds more). */
export const hasTranslationTarget = (model: TranslationModel): boolean =>
  TARGETS[model] !== undefined

/** The write rules of a model with language rows; a model not yet given them is a bug. */
export function translationTargetOf(model: TranslationModel): TranslationTarget {
  const target = TARGETS[model]
  if (!target) {
    throw new Error(`no language rows for ${model} yet (adr/0089)`)
  }
  return target
}
