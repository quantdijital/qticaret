import type { MedusaContainer } from "@medusajs/framework/types"
import type { SeoOverrides, SeoSubject } from "../../lib/seo/resolve"
import { CATALOG_LOCALE, storefrontPathIn } from "../../lib/seo/locales"
import { CONTENT_MODULE } from "../../modules/content"
import type ContentModuleService from "../../modules/content/service"
import { authorPostCounts } from "../content/author-reads"
import { bioParagraphs } from "../content/author-rules"
import { livePostsUnder } from "../content/term-reads"
import { approvedSourceIds, servedTranslations } from "../translations/store-reads"
import { authorSubject } from "./payload-author"
import { termSubject } from "./payload-content"
import { overridesIn } from "./payload-language"

/**
 * A blog archive's and an author's `seo` subject in another language
 * (docs/24 §3 C8, K22), as `payload-language.ts` builds a post's: the
 * Turkish subject's language-free parts kept (its image, its robots), its
 * words the language's rows: a term's name and text, an author's title and
 * bio (their name as written). Described by its own text, else its newest
 * posts open in the language, titled there; nothing Turkish stays. The
 * index gate (`isOpenRecord`) measured it whole, with a post served there,
 * before this is asked.
 */

type Container = Pick<MedusaContainer, "resolve">

// An archive with no text of its own is described by its newest posts' titles, as in Turkish
const DESCRIBING_POSTS = 5

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "")

const blogTrail = (locale: string): SeoSubject["trail"] => [
  { name: "Blog", path: storefrontPathIn(locale, "/blog") },
]

/** These posts' titles in the language, in their order; one not served there is left out. */
async function titlesIn(container: Container, ids: readonly string[], locale: string) {
  const served = await servedTranslations(
    container,
    "content_entry",
    ids.map((id) => ({ id, kind: "post" })),
    locale,
    { select: ["title", "translation_status"] }
  )
  return ids.flatMap((id) => text(served.get(id)?.["title"]) || [])
}

/** The language's SEO fields; a page with no post served there kept out of search. */
async function overridesOf(
  container: Container,
  subject: SeoSubject,
  locale: string,
  count: number
): Promise<SeoOverrides | null> {
  const overrides = await overridesIn(container, subject.overrides, locale)
  return count > 0 || !overrides ? overrides : { ...overrides, robots_override: "noindex_follow" }
}

/** A blog category's or tag's archive in the language: its row's name and text, its posts there. */
export async function termInLanguage(
  container: Container,
  subject: SeoSubject,
  id: string,
  locale: string
): Promise<SeoSubject> {
  const [served, posts] = await Promise.all([
    servedTranslations(container, "content_term", [{ id }], locale, {
      select: ["name", "description", "translation_status"],
    }),
    livePostsUnder(container as MedusaContainer, [id], {
      skip: 0,
      take: DESCRIBING_POSTS,
      locale,
    }),
  ])
  const row = served.get(id)
  const name = text(row?.["name"])
  const titles = await titlesIn(container, posts.ids, locale)
  const listed = subject.kind === "post_tag" ? `Posts tagged ${name}` : `Posts in ${name}`
  return {
    ...subject,
    name,
    description:
      text(row?.["description"]) ||
      (name && titles.length > 0 ? `${listed}: ${titles.join(", ")}.` : ""),
    overrides: await overridesOf(container, subject, locale, posts.count),
    image: subject.image ? { ...subject.image, alt: name } : null,
    trail: blogTrail(locale),
  }
}

/** An author's live posts open in the language, counted, and the newest ones' titles there. */
async function authorPostsIn(container: Container, id: string, locale: string) {
  const listable = await approvedSourceIds(container, "content_entry", locale)
  const [posts, counts] = await Promise.all([
    listable.length > 0
      ? container
          .resolve<ContentModuleService>(CONTENT_MODULE)
          .listContentEntries(
            { kind: "post", status: "published", author_id: id, id: listable },
            { select: ["id"], take: DESCRIBING_POSTS, order: { published_at: "DESC" } }
          )
      : Promise.resolve([]),
    authorPostCounts(container as MedusaContainer, [id], { live: true, locale }),
  ])
  return {
    count: counts.get(id) ?? 0,
    titles: await titlesIn(
      container,
      posts.map((post) => post.id),
      locale
    ),
  }
}

/**
 * An author's page in the language: their name as written, their title and
 * bio the language's (none where it has none), their posts there.
 */
export async function authorInLanguage(
  container: Container,
  subject: SeoSubject,
  id: string,
  locale: string
): Promise<SeoSubject> {
  const [served, posts] = await Promise.all([
    servedTranslations(container, "content_author", [{ id }], locale, {
      select: ["job_title", "bio", "translation_status"],
    }),
    authorPostsIn(container, id, locale),
  ])
  const row = served.get(id)
  const bio = bioParagraphs(text(row?.["bio"]) || null)
  return {
    ...subject,
    description:
      bio.join(" ") ||
      (posts.titles.length > 0 ? `Posts by ${subject.name}: ${posts.titles.join(", ")}.` : ""),
    overrides: await overridesOf(container, subject, locale, posts.count),
    trail: blogTrail(locale),
    profile: subject.profile && {
      ...subject.profile,
      person: {
        ...subject.profile.person,
        url: subject.path,
        jobTitle: text(row?.["job_title"]) || null,
        description: bio[0] ?? null,
      },
    },
  }
}

/** A blog archive's subject, in the language its words are asked in. */
export async function termIn(container: MedusaContainer, id: string, path: string, locale: string) {
  const subject = await termSubject(container, id, path)
  return subject && locale !== CATALOG_LOCALE
    ? termInLanguage(container, subject, id, locale)
    : subject
}

/** An author's page's subject, in the language its words are asked in. */
export async function authorIn(
  container: MedusaContainer,
  id: string,
  path: string,
  locale: string
) {
  const subject = await authorSubject(container, id, path)
  return subject && locale !== CATALOG_LOCALE
    ? authorInLanguage(container, subject, id, locale)
    : subject
}
