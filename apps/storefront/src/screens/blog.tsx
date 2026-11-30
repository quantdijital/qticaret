import { notFound, permanentRedirect } from "next/navigation"
import type { Resolution, StoreContentSummary } from "@qticaret/types"
import type { BlogIndexPageView, Translate } from "@qticaret/ui"
import { prefixedLocation } from "@/lib/seo/locale-records"
import { requestT } from "@/lib/i18n/request"
import { breadcrumbJsonLd } from "@/lib/seo/breadcrumbs"
import { JsonLd } from "@/lib/seo/JsonLd"
import { blogAuthor, blogPosts, blogTermDescription, blogTerms } from "@/lib/store-api/blog"
import { siteSeo } from "@/lib/store-api/requests"
import { authorView } from "@/lib/views/authors"
import { BLOG_PAGE_SIZE, blogPageOf, blogPagination, blogTermBar } from "@/lib/views/blog"
import { postCards } from "@/lib/views/posts"
import { listingTextView } from "@/lib/views/listing-text"
import { breadcrumbsOf } from "@/lib/views/product"
import { currentTheme } from "@/lib/views/theme-settings"
import { theme } from "@/theme"
import type { Query } from "./shop"
import { isPrefixedLocale, routeTo } from "@qticaret/ui/routes"
import { localeOf } from "@qticaret/ui/lib/locale"

type Entity = Extract<Resolution, { type: "entity" }>
interface Posts {
  entries: StoreContentSummary[]
  count: number
}

/**
 * A record page's own address: the proxy hands the catch-all a page drawn
 * in another language at its path without the prefix (`/blog/category/x`),
 * the language riding beside it; its links and pages sit under it (docs/24 C8).
 */
function pagePath(url: URL, t: Translate): string {
  const locale = localeOf(t)
  return isPrefixedLocale(locale) ? prefixedLocation(locale, url.pathname) : url.pathname
}

/**
 * One page of a blog list at `base`, twelve posts a page: `?sayfa=1`
 * answers with the bare address (301), a page past the last or a page
 * that is no number with a 404 (docs/13 §7), as every list does.
 */
async function blogList(
  base: string,
  raw: string | string[] | undefined,
  load: (offset: number, limit: number) => Promise<Posts>
): Promise<Pick<BlogIndexPageView, "posts" | "pagination">> {
  const t = await requestT()
  const page = blogPageOf(raw)
  if (page === null) {
    notFound()
  }
  if (raw === "1") {
    permanentRedirect(base)
  }
  const { entries, count } = await load((page - 1) * BLOG_PAGE_SIZE, BLOG_PAGE_SIZE)
  const pages = Math.max(1, Math.ceil(count / BLOG_PAGE_SIZE))
  if (page > pages) {
    notFound()
  }
  return { posts: postCards(entries, t), pagination: blogPagination(base, page, pages) }
}

/** `/blog` (D10): the shop's posts, newest first, with its categories as a bar above them. */
export async function BlogIndexScreen({ query }: { query: Query }) {
  const t = await requestT()
  const [site, list, categories] = await Promise.all([
    siteSeo(),
    blogList(routeTo("blog", localeOf(t)), query["sayfa"], (offset, limit) =>
      blogPosts(offset, limit)
    ),
    blogTerms("category"),
  ])
  return (
    <>
      <JsonLd
        blocks={breadcrumbJsonLd(site.canonical_host, [
          { name: t("home.label"), path: routeTo("home", localeOf(t)) },
          { name: t("blog.title"), path: routeTo("blog", localeOf(t)) },
        ])}
      />
      <theme.BlogIndexPage
        t={t}
        view={{
          title: t("blog.title"),
          breadcrumbs: [
            { label: t("home.label"), path: routeTo("home", localeOf(t)) },
            { label: t("blog.title"), path: null },
          ],
          ...list,
          terms: blogTermBar(categories, routeTo("blog", localeOf(t)), t),
          activeTerm: null,
        }}
      />
    </>
  )
}

const NONE: Posts = { entries: [], count: 0 }

/**
 * A blog category's or tag's archive (`/blog/kategori/{handle}`,
 * `/blog/etiket/{handle}`, adr/0019 ek 2026-11-03): its live posts as the
 * blog lists them, its own words at the foot of the first page, after the
 * posts, as a product category's (adr/0075 Ek 2026-11-24: formatted as the
 * shop wrote them, in the theme's "Liste metni" look, folded behind
 * "Devamını oku"). Resolve found it; its title, robots (noindex while it
 * has no live post) and JSON-LD are the backend's.
 */
export async function BlogArchiveScreen({ page, url }: { page: Entity; url: URL }) {
  const t = await requestT()
  const kind = page.entity_type === "post_tag" ? "tag" : "category"
  const asked = url.searchParams.getAll("sayfa")
  const raw = asked.length > 1 ? asked : asked[0]
  // The formatted text is read beside the lists, only for the first page, where it is drawn
  const first = blogPageOf(raw) === 1
  const [terms, categories, text, settings] = await Promise.all([
    blogTerms(kind),
    blogTerms("category"),
    first ? blogTermDescription(page.entity_id) : null,
    currentTheme(),
  ])
  // Only a term with live posts is listed; one without has none to show
  const term = terms.find((each) => each.id === page.entity_id) ?? null
  const list = await blogList(pagePath(url, t), raw, (offset, limit) =>
    term ? blogPosts(offset, limit, kind, term.handle) : Promise.resolve(NONE)
  )
  const name = term?.name ?? page.seo?.breadcrumbs.at(-1)?.name ?? ""
  return (
    <>
      <JsonLd blocks={page.seo?.jsonLd ?? []} />
      <theme.BlogIndexPage
        t={t}
        view={{
          title: name,
          breadcrumbs: breadcrumbsOf(page.seo, t("home.label"), name, localeOf(t)),
          ...list,
          terms: blogTermBar(categories, pagePath(url, t), t),
          // Its words at the foot now (adr/0075 Ek 2026-11-24), none under the title
          activeTerm: { kind, name, description: [] },
          footText: term
            ? listingTextView(
                { html: text?.description_html, plain: text?.description },
                settings.listing_text,
                list.pagination.page
              )
            : null,
        }}
      />
    </>
  )
}

/**
 * A blog author's page (`/blog/yazar/{handle}`, adr/0060): who they are
 * (photo, name, title, links on every page; the bio, like an archive's own
 * words, on the first only), then their live posts as the blog lists
 * them. Resolve found it; its title, robots (noindex while they have no
 * live post) and JSON-LD (`ProfilePage` + `Person`) are the backend's.
 */
export async function BlogAuthorScreen({ page, url }: { page: Entity; url: URL }) {
  const t = await requestT()
  const [author, categories] = await Promise.all([
    blogAuthor(page.entity_id),
    blogTerms("category"),
  ])
  const asked = url.searchParams.getAll("sayfa")
  const list = await blogList(
    pagePath(url, t),
    asked.length > 1 ? asked : asked[0],
    (offset, limit) =>
      author.post_count > 0
        ? blogPosts(offset, limit, "author", author.handle)
        : Promise.resolve(NONE)
  )
  return (
    <>
      <JsonLd blocks={page.seo?.jsonLd ?? []} />
      <theme.BlogIndexPage
        t={t}
        view={{
          title: author.name,
          breadcrumbs: breadcrumbsOf(page.seo, t("home.label"), author.name, localeOf(t)),
          ...list,
          terms: blogTermBar(categories, pagePath(url, t), t),
          activeTerm: null,
          // Their page is this one, in its language
          activeAuthor: authorView({ ...author, path: pagePath(url, t) }, t, {
            bio: list.pagination.page === 1,
          }),
        }}
      />
    </>
  )
}
