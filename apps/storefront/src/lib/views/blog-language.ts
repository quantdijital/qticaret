import type {
  StoreContentAuthor,
  StoreContentSummary,
  StoreContentTerm,
  StoreContentTermSummary,
} from "@qticaret/types"
import { ROUTE_DEFAULT_LOCALE } from "@qticaret/ui/routes"
import { requestLocale } from "@/lib/i18n/request"
import { pathsOf } from "@/lib/store-api/requests"

/**
 * The blog's links in another language (docs/24 §3 C8, K10, K22): the
 * Store API names a post, an archive and an author at their Turkish
 * paths; under `/en` each link takes the record's own address there
 * (`/store/seo/paths`, which answers only for a page the index gate
 * opened). One with no page there is left out: a card, a term in the bar,
 * a post's category or tag, an author's link; never a Turkish page or a
 * 404. In Turkish the answer is the Store API's, unread.
 */

type Paths = Record<string, string>

const translated = async (): Promise<boolean> => (await requestLocale()) !== ROUTE_DEFAULT_LOCALE

const termType = (kind: "category" | "tag") => (kind === "tag" ? "post_tag" : "post_category")

const termAt = <T extends StoreContentTerm>(term: T, paths: Paths): T | null => {
  const path = paths[term.id]
  return path ? { ...term, path } : null
}

/** Posts in the language: each at its own address there, its category and tags only where open. */
export async function postsInLanguage<T extends StoreContentSummary>(entries: T[]): Promise<T[]> {
  if (entries.length === 0 || !(await translated())) {
    return entries
  }
  const categories = entries.flatMap((entry) => (entry.category ? [entry.category.id] : []))
  const tags = entries.flatMap((entry) => (entry.tags ?? []).map((tag) => tag.id))
  const [posts, categoryPaths, tagPaths] = await Promise.all([
    pathsOf(
      "post",
      entries.map((entry) => entry.id)
    ),
    categories.length > 0 ? pathsOf("post_category", categories) : Promise.resolve({}),
    tags.length > 0 ? pathsOf("post_tag", tags) : Promise.resolve({}),
  ])
  return entries.flatMap((entry) => {
    const path = posts[entry.id]
    return path
      ? [
          {
            ...entry,
            path,
            ...(entry.category !== undefined
              ? { category: entry.category && termAt(entry.category, categoryPaths) }
              : {}),
            ...(entry.tags
              ? { tags: entry.tags.flatMap((tag) => termAt(tag, tagPaths) ?? []) }
              : {}),
          },
        ]
      : []
  })
}

/** A blog's categories or tags in the language: only those with an archive there, at it. */
export async function termsInLanguage(
  terms: StoreContentTermSummary[]
): Promise<StoreContentTermSummary[]> {
  if (terms.length === 0 || !(await translated())) {
    return terms
  }
  const kinds = [...new Set(terms.map((term) => term.kind))]
  const found = await Promise.all(
    kinds.map((kind) =>
      pathsOf(
        termType(kind),
        terms.filter((term) => term.kind === kind).map((term) => term.id)
      )
    )
  )
  const paths: Paths = {}
  for (const each of found) {
    Object.assign(paths, each)
  }
  return terms.flatMap((term) => termAt(term, paths) ?? [])
}

/**
 * A post read whole, its links in the language: its category and tags at
 * their archives there (others left out), its author at their page there,
 * else no author box (their name alone, as a post written before authors).
 */
export async function entryLinksInLanguage<
  E extends {
    category?: StoreContentTerm | null
    tags?: StoreContentTerm[]
    author?: StoreContentAuthor | null
  },
>(entry: E): Promise<E> {
  if (!(await translated())) {
    return entry
  }
  const { category, tags = [], author } = entry
  const [categoryPaths, tagPaths, shown] = await Promise.all([
    category ? pathsOf("post_category", [category.id]) : Promise.resolve({}),
    tags.length > 0
      ? pathsOf(
          "post_tag",
          tags.map((tag) => tag.id)
        )
      : Promise.resolve({}),
    author ? authorInLanguage(author) : Promise.resolve(author),
  ])
  return {
    ...entry,
    ...(category !== undefined ? { category: category && termAt(category, categoryPaths) } : {}),
    ...(entry.tags ? { tags: tags.flatMap((tag) => termAt(tag, tagPaths) ?? []) } : {}),
    ...(author !== undefined ? { author: shown } : {}),
  }
}

/** An author in the language at their page there; null when it is not open there. */
export async function authorInLanguage<A extends StoreContentAuthor>(author: A): Promise<A | null> {
  if (!(await translated())) {
    return author
  }
  const paths = await pathsOf("post_author", [author.id])
  const path = paths[author.id]
  return path ? { ...author, path } : null
}
