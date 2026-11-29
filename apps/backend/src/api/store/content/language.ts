import type { MedusaContainer } from "@medusajs/framework/types"
import { CATALOG_LOCALE } from "../../../lib/seo/locales"
import {
  approvedSourceIds,
  inLanguage,
  servedTranslation,
  servedTranslations,
} from "../../../workflows/translations/store-reads"
import type { Row } from "../../../workflows/translations/target"

/**
 * Blog posts and content pages in another language (adr/0089 §6): only
 * the entries with an approved, complete row there; their title, text,
 * summary and cover alt the language's, null where it has none. The
 * opening and word count are the language's own. Categories, tags and an
 * author's title and bio have no language rows yet (C4 part 2), so they
 * are left out rather than shown in Turkish (K22).
 */

// A list measures a post's text by its kept opening, never the document
const LISTED = (row: Row): Row => ({ ...row, body: row["body_summary"] })
const DERIVED = ["body_summary", "word_count"] as const
const LIST_ROW_FIELDS = [
  "kind",
  "title",
  "excerpt",
  "image_alt",
  "body_summary",
  "word_count",
  "translation_status",
]

export const isTranslated = (locale: string): boolean => locale !== CATALOG_LOCALE

/** The ids a list in `locale` may hold (its paging filter); null in the default language. */
export async function listableIds(
  container: MedusaContainer,
  locale: string
): Promise<string[] | null> {
  return isTranslated(locale) ? approvedSourceIds(container, "content_entry", locale) : null
}

/** A page of listed entries in `locale`: the served ones, in the language. */
export async function listedInLanguage<T extends { id: string }>(
  container: MedusaContainer,
  entries: T[],
  locale: string
): Promise<T[]> {
  if (!isTranslated(locale)) {
    return entries
  }
  const served = await servedTranslations(container, "content_entry", entries, locale, {
    select: LIST_ROW_FIELDS,
    project: LISTED,
  })
  return entries.flatMap((entry) => {
    const row = served.get(entry.id)
    return row ? [inLanguage("content_entry", entry, row, DERIVED)] : []
  })
}

/** One entry in `locale`, its body the language's; 404 when it is not served there. */
export async function entryInLanguage<T extends { id: string }>(
  container: MedusaContainer,
  entry: T,
  locale: string
): Promise<T> {
  if (!isTranslated(locale)) {
    return entry
  }
  const row = await servedTranslation(container, "content_entry", entry, locale)
  return inLanguage("content_entry", entry, row, DERIVED)
}

/** An author as a list or page shows them, without the texts that have no language rows yet. */
export function authorInLanguage<A extends Record<string, unknown>>(
  author: A | null,
  locale: string
): A | null {
  if (!author || !isTranslated(locale)) {
    return author
  }
  return {
    ...author,
    ...("job_title" in author ? { job_title: null } : {}),
    ...("bio" in author ? { bio: null } : {}),
  }
}
