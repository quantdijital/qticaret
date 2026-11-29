import type { ContentDoc } from "../../lib/content"
import { hasText } from "../../lib/content/plain"
import { listingDescriptionChanges } from "../../lib/catalog/listing-description"
import { ValidationError } from "../../lib/errors"
import { CATALOG_EXTENSION_MODULE } from "../../modules/catalog-extension"
import { CONTENT_MODULE } from "../../modules/content"
import { bioOf, jobTitleOf } from "../content/author-rules"
import { lineOf } from "../content/rules"
import { TERM_LIMITS, termDescription } from "../content/term-plan"
import type { TranslationTarget } from "./target"

/**
 * The language rows of a blog's terms and authors and of the catalog's own
 * texts beyond Medusa's (adr/0089 Ek C4 part 2). Each write is cleaned as
 * the Turkish save cleans it; the bodies are already shaped by the
 * route's schemas.
 */

export const has = (values: Record<string, unknown>, key: string): boolean =>
  values[key] !== undefined

const textOrNull = (value: unknown): string | null => (typeof value === "string" ? value : null)

/**
 * A description and its document as a brand's or a collection's save
 * stores them (adr/0075): the document's plain text goes with it; plain
 * text alone drops the document. Only what changes is returned.
 */
function listingText(values: Record<string, unknown>, row: Record<string, unknown> | null) {
  const text = has(values, "description")
    ? (textOrNull(values["description"])?.trim() ?? "") || null
    : undefined
  const changes = listingDescriptionChanges(
    {
      doc: values["description_doc"] as ContentDoc | null | undefined,
      ...(values["description_doc"] === undefined ? { text } : {}),
    },
    {
      doc: row?.["description_doc"] ?? null,
      description: (row?.["description"] as string | null | undefined) ?? null,
    },
    null
  )
  return {
    ...(text !== undefined && values["description_doc"] === undefined ? { description: text } : {}),
    ...(changes.description !== undefined ? { description: changes.description } : {}),
    ...(changes.doc !== undefined ? { description_doc: changes.doc } : {}),
  }
}

/** A blog category's or tag's name and text in the language (its handle is the registry's, C3). */
export const CONTENT_TERM: TranslationTarget = {
  model: "content_term",
  module: CONTENT_MODULE,
  plural: "ContentTerms",
  unknown: "content.term_unknown",
  // Non-null structure; the handle's index counts source rows only
  carry: ["kind", "handle", "rank"],
  prepare: (_container, values, { row }) => {
    const named = has(values, "name") || !row
    const name = named
      ? lineOf(textOrNull(values["name"]) ?? "", TERM_LIMITS.name, "content.term_name_invalid")
      : null
    if (named && name === "") {
      throw new ValidationError("content.term_name_invalid", { field: "name" })
    }
    const described = has(values, "description") || has(values, "description_doc")
    return Promise.resolve({
      ...(named ? { name } : {}),
      ...(described
        ? termDescription(
            {
              description: values["description"] as string | null | undefined,
              description_doc: values["description_doc"] as ContentDoc | null | undefined,
            },
            row as { description: string | null; description_doc?: unknown } | null
          )
        : {}),
    })
  },
}

/** A blog author's title and bio in the language; their name is not translated. */
export const CONTENT_AUTHOR: TranslationTarget = {
  model: "content_author",
  module: CONTENT_MODULE,
  plural: "ContentAuthors",
  unknown: "content.author_unknown",
  // The person is the source's: their name and handle stand on the row as on the source
  carry: ["name", "handle"],
  prepare: (_container, values) =>
    Promise.resolve({
      ...(has(values, "job_title")
        ? { job_title: jobTitleOf(textOrNull(values["job_title"])) }
        : {}),
      ...(has(values, "bio") ? { bio: bioOf(textOrNull(values["bio"])) } : {}),
    }),
}

/** A collection's text and cover alt in the language (adr/0075); visibility and picture are the source's. */
export const COLLECTION_EXTENSION: TranslationTarget = {
  model: "collection_extension",
  module: CATALOG_EXTENSION_MODULE,
  plural: "CollectionExtensions",
  unknown: "catalog.collection_unknown",
  carry: [],
  prepare: (_container, values, { row }) =>
    Promise.resolve({
      ...listingText(values, row),
      ...(has(values, "image_alt") ? { image_alt: textOrNull(values["image_alt"]) } : {}),
    }),
}

/** A category's text document in the language (adr/0075); a document without text is none. */
export const CATEGORY_EXTENSION: TranslationTarget = {
  model: "category_extension",
  module: CATALOG_EXTENSION_MODULE,
  plural: "CategoryExtensions",
  unknown: "catalog.category_unknown",
  carry: ["category_id"],
  prepare: (_container, values) => {
    const doc = values["description_doc"] as ContentDoc | null | undefined
    return Promise.resolve(
      has(values, "description_doc") ? { description_doc: doc && hasText(doc) ? doc : null } : {}
    )
  },
}

/** A category picture's alt text in the language; the picture is the source's. */
export const CATEGORY_IMAGE: TranslationTarget = {
  model: "category_image",
  module: CATALOG_EXTENSION_MODULE,
  plural: "CategoryImages",
  unknown: "catalog.category_unknown",
  carry: ["category_id", "url"],
  prepare: (_container, values) =>
    Promise.resolve(has(values, "alt") ? { alt: textOrNull(values["alt"]) } : {}),
}
