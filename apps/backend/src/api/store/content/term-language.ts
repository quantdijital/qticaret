import type { MedusaContainer } from "@medusajs/framework/types"
import { CATALOG_LOCALE } from "../../../lib/seo/locales"
import type { EntryTerms, TermView } from "../../../workflows/content/term-reads"
import {
  inLanguage,
  inLanguageOrBlank,
  servedTranslations,
} from "../../../workflows/translations/store-reads"

/**
 * A blog's categories and tags, and its authors' title and bio, in another
 * language (adr/0089 Ek C4 part 2). A term exists there only with an
 * approved row holding its name: one without is left out (a post shows no
 * category rather than a Turkish one). An author is always there (their
 * name is not translated); their title and bio are the language's, none
 * where it has none.
 */

const translated = (locale: string): boolean => locale !== CATALOG_LOCALE

/** The terms served in `locale`, by id, in the language. */
export async function termsInLanguage<T extends { id: string; name: string }>(
  container: MedusaContainer,
  terms: readonly T[],
  locale: string
): Promise<Map<string, T>> {
  const served = await servedTranslations(container, "content_term", terms, locale, {
    select: ["name", "description", "description_doc", "translation_status"],
  })
  return new Map(
    terms.flatMap((term) => {
      const row = served.get(term.id)
      return row ? [[term.id, inLanguage("content_term", term, row)] as const] : []
    })
  )
}

/** Each entry's category and tags in `locale`: only the terms served there, named in it. */
export async function entryTermsInLanguage(
  container: MedusaContainer,
  terms: Map<string, EntryTerms>,
  locale: string
): Promise<Map<string, EntryTerms>> {
  if (!translated(locale)) {
    return terms
  }
  const all = new Map<string, TermView>()
  for (const entry of terms.values()) {
    for (const term of [entry.category, ...entry.tags]) {
      if (term) {
        all.set(term.id, term)
      }
    }
  }
  const served = await termsInLanguage(container, [...all.values()], locale)
  const named = (term: TermView): TermView | null => {
    const row = served.get(term.id)
    return row ? { ...term, name: row.name } : null
  }
  return new Map(
    [...terms].map(([id, entry]) => [
      id,
      {
        category: entry.category ? named(entry.category) : null,
        tags: entry.tags.flatMap((tag) => named(tag) ?? []),
      },
    ])
  )
}

/** Authors in `locale`: their title and bio the language's (null without a served row). */
export async function authorsInLanguage<A extends { id: string }>(
  container: MedusaContainer,
  authors: Map<string, A>,
  locale: string
): Promise<Map<string, A>> {
  if (!translated(locale) || authors.size === 0) {
    return authors
  }
  const served = await servedTranslations(
    container,
    "content_author",
    [...authors.values()],
    locale,
    { select: ["job_title", "bio", "translation_status"] }
  )
  return new Map(
    [...authors].map(([id, author]) => [
      id,
      inLanguageOrBlank("content_author", author, served.get(id)),
    ])
  )
}
