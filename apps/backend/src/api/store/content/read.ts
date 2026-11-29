import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { docStats, renderDoc, summaryOf } from "../../../lib/content"
import type { ContentDoc } from "../../../lib/content"
import { CATALOG_LOCALE } from "../../../lib/seo/locales"
import { DESCRIPTION_EXCERPT } from "../../../lib/seo/resolve"
import { fillShopDoc, fillShopText } from "../../../lib/shop/tokens"
import { CONTENT_MODULE } from "../../../modules/content"
import type ContentModuleService from "../../../modules/content/service"
import type { ContentEntryRecord } from "../../../modules/content/service"
import { contentPath } from "../../../workflows/content/paths"
import { livePostsUnder, termIdOf, termsOfEntries } from "../../../workflows/content/term-reads"
import type { EntryTerms } from "../../../workflows/content/term-reads"
import { shopInfoValues } from "../../../workflows/shop/info-values"
import { authorIdOf } from "../../../workflows/content/author-reads"
import { entryAuthor, listedAuthors } from "./authors"
import { entryTermsInLanguage } from "./term-language"
import { entryInLanguage, listableIds, listedInLanguage } from "./language"
import { cardTargets } from "./cards"
import { bodyImagesOf, coverOf, coversOf } from "./covers"
import type { StoreGetContentType } from "./validators"

// A reader's pace, for the "n min" a theme may show
const WORDS_PER_MINUTE = 200

// What a list shows: never the document itself (its summary and word count are kept at save)
const LIST_FIELDS = [
  "id",
  "kind",
  "title",
  "handle",
  "excerpt",
  "body_summary",
  "word_count",
  "image_url",
  "image_alt",
  "author_name",
  "author_id",
  "published_at",
  "revised_at",
] as const

type Listed = Pick<ContentEntryRecord, (typeof LIST_FIELDS)[number]>

const service = (container: MedusaContainer) =>
  container.resolve<ContentModuleService>(CONTENT_MODULE)

/** What the storefront shows of an entry in a list; its own summary, else its opening. */
const summary = (entry: Listed) => ({
  id: entry.id,
  kind: entry.kind,
  title: entry.title,
  handle: entry.handle,
  path: contentPath(entry),
  excerpt: entry.excerpt ?? summaryOf(entry.body_summary, DESCRIPTION_EXCERPT),
  image_url: entry.image_url,
  image_alt: entry.image_alt,
  author_name: entry.author_name,
  published_at: entry.published_at,
  revised_at: entry.revised_at,
  reading_minutes: Math.max(1, Math.round(entry.word_count / WORDS_PER_MINUTE)),
})

const NOT_FILED: EntryTerms = { category: null, tags: [] }

/**
 * The terms the query names (a category and a tag: posts under both); null
 * when it names neither, none when one of them does not exist.
 */
async function termsNamed(
  container: MedusaContainer,
  query: StoreGetContentType
): Promise<string[] | null> {
  const named = [
    ...(query.category ? [termIdOf(container, "category", query.category)] : []),
    ...(query.tag ? [termIdOf(container, "tag", query.tag)] : []),
  ]
  if (named.length === 0) {
    return null
  }
  const ids = await Promise.all(named)
  return ids.every((id): id is string => id !== null) ? ids : []
}

/**
 * A category's or tag's page of live posts, in the order the paging read
 * them; in another language only those with an approved row there (its archive's count).
 */
async function filedPage(
  container: MedusaContainer,
  termIds: string[],
  query: StoreGetContentType,
  locale: string
): Promise<[Listed[], number]> {
  const { ids, count } = await livePostsUnder(container, termIds, {
    skip: query.offset,
    take: query.limit,
    locale,
  })
  const rows = ids.length
    ? await service(container).listContentEntries(
        { id: ids, status: "published" },
        { select: [...LIST_FIELDS], take: null }
      )
    : []
  const byId = new Map(rows.map((row) => [row.id, row]))
  return [ids.flatMap((id) => byId.get(id) ?? []), count]
}

/**
 * Live entries, the newest first, a post with its category and tags; a
 * category or tag narrows them to its posts, read a page at a time (one
 * statement, however many posts a term holds). Page SEO comes from
 * `/store/seo/resolve`.
 */
export async function storeContentList(
  container: MedusaContainer,
  query: StoreGetContentType,
  // adr/0089: another language lists only the entries served in it
  locale: string = CATALOG_LOCALE
) {
  const page = { offset: query.offset, limit: query.limit }
  const [termIds, authorId] = await Promise.all([
    termsNamed(container, query),
    // An author's page lists their posts (adr/0060)
    query.author ? authorIdOf(container, query.author) : Promise.resolve(undefined),
  ])
  // An author's posts are not read under a term (no page asks for both)
  if (termIds?.length === 0 || authorId === null || (termIds && authorId)) {
    return { entries: [], count: 0, ...page }
  }
  const listable = await listableIds(container, locale)
  const [found, count] = termIds
    ? await filedPage(container, termIds, query, locale)
    : await service(container).listAndCountContentEntries(
        {
          status: "published",
          ...(query.kind ? { kind: query.kind } : {}),
          ...(authorId ? { kind: "post" as const, author_id: authorId } : {}),
          ...(listable ? { id: listable } : {}),
        },
        {
          select: [...LIST_FIELDS],
          skip: query.offset,
          take: query.limit,
          order: { published_at: "DESC" },
        }
      )
  const entries = await listedInLanguage(container, found, locale)
  const [values, terms, covers, authors] = await Promise.all([
    shopInfoValues(container),
    termsOfEntries(
      container,
      entries.map((entry) => entry.id)
    ).then((found) => entryTermsInLanguage(container, found, locale)),
    coversOf(
      container,
      entries.map((entry) => entry.image_url)
    ),
    listedAuthors(
      container,
      entries.map((entry) => entry.author_id),
      locale
    ),
  ])
  return {
    entries: entries.map((entry) => {
      const listed = summary(entry)
      const author = (entry.author_id ? authors.get(entry.author_id) : undefined) ?? null
      return {
        ...listed,
        ...coverOf(covers, entry.image_url),
        excerpt: fillShopText(listed.excerpt, values),
        // adr/0089: in another language, only the terms served there
        ...(terms.get(entry.id) ?? NOT_FILED),
        // The author's record names them; the old text stands in for a post without one
        author,
        author_name: author?.name ?? entry.author_name,
      }
    }),
    count,
    ...page,
  }
}

/**
 * One live entry with its HTML (adr/0019): rendered here from the checked
 * document, its cards drawn from live products and categories at their
 * current paths. A draft answers 404 as if it did not exist.
 */
export async function storeContentEntry(
  container: MedusaContainer,
  id: string,
  // A draft's signed preview (`previewEntryOf`) opens it whatever its status
  { draft = false, locale = CATALOG_LOCALE }: { draft?: boolean; locale?: string } = {}
) {
  const [found] = await service(container).listContentEntries(
    draft ? { id } : { id, status: "published" },
    { take: 1 }
  )
  if (!found) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "content.unknown")
  }
  // adr/0089: another language serves its approved, complete row, else 404
  const entry = await entryInLanguage(container, found, locale)
  // The shop's details stand where the text names them (adr/0048)
  const values = await shopInfoValues(container)
  const body = fillShopDoc(entry.body as unknown as ContentDoc, values)
  const listed = summary(entry)
  const stats = docStats(body)
  const [terms, covers, author, images] = await Promise.all([
    termsOfEntries(container, [entry.id]).then((found) =>
      entryTermsInLanguage(container, found, locale)
    ),
    coversOf(container, [entry.image_url]),
    entryAuthor(container, entry.author_id, locale),
    bodyImagesOf(
      container,
      stats.images.map((image) => image.src)
    ),
  ])
  return {
    ...listed,
    ...coverOf(covers, entry.image_url),
    excerpt: fillShopText(listed.excerpt, values),
    // Who wrote it, whole, for the byline and the author box (adr/0060)
    author,
    author_name: author?.name ?? entry.author_name,
    // A post's category and tags, at their archives' paths (adr/0019 ek 2026-11-03)
    ...(terms.get(entry.id) ?? NOT_FILED),
    html: renderDoc(body, await cardTargets(container, body)),
    // The text's library pictures: their size and versions (docs/21 2026-11-06)
    images,
    // For a table of contents
    headings: stats.headings,
  }
}
