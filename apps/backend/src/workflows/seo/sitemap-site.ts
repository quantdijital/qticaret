import type { MedusaContainer } from "@medusajs/framework/types"
import { hreflangSet } from "../../lib/seo/hreflang"
import {
  DRAWN_IN_LANGUAGE,
  SITE_PAGE_PATHS,
  isDrawnIn,
  isSitePageWhole,
} from "../../lib/seo/locale-gate"
import type { GatedKind, SitePage } from "../../lib/seo/locale-gate"
import { CATALOG_LOCALE, storefrontPathIn } from "../../lib/seo/locales"
import type { SitemapEntry } from "../../lib/seo/sitemap"
import { SALE_PATH } from "../../lib/seo/url-patterns"
import { CONTENT_MODULE } from "../../modules/content"
import type ContentModuleService from "../../modules/content/service"
import { PRODUCT_REVIEWS_MODULE } from "../../modules/product-reviews"
import type ProductReviewsModuleService from "../../modules/product-reviews/service"
import { isAnythingOnSale } from "../pricing/sale-products"
import { publishedLayout } from "../storefront/layout-read"
import { approvedSourceIds } from "../translations/store-reads"

/** The languages the sitemap lists besides Turkish, and how a URL names its versions. */
export interface SiteLanguages {
  host: string
  locales: readonly string[]
  xDefault: string | null
}

/** Which of the storefront's pages are whole in `locale`'s design (`layoutPagesComplete`). */
export type SitePagesWhole = (page: SitePage) => boolean

/**
 * Whether a live blog post is open in `locale` (its approved row there, as
 * `/store/content?locale=` lists them): the blog index is a page there only then.
 */
async function hasLivePostIn(container: MedusaContainer, locale: string): Promise<boolean> {
  const ids = await approvedSourceIds(container, "content_entry", locale)
  if (ids.length === 0) {
    return false
  }
  const posts = await container
    .resolve<ContentModuleService>(CONTENT_MODULE)
    .listContentEntries({ id: ids, kind: "post", status: "published" }, { select: ["id"], take: 1 })
  return posts.length > 0
}

/**
 * A language's open storefront pages: the design's whole ones (`whole`,
 * `layoutPagesComplete`), the blog index only while a post is open there
 * (docs/24 C8; the storefront's `localeMetadata` gates it alike). Pure.
 */
export function openSitePages(
  whole: { shell: boolean; home: boolean } | null | undefined,
  postsOpen: boolean
): SitePagesWhole {
  return (page) => isSitePageWhole(whole, page) && (page !== "blog" || postsOpen)
}

/** The design's whole pages in a language, read only when the storefront draws one of its pages there. */
async function wholeSitePages(
  container: MedusaContainer,
  locale: string,
  pages: readonly SitePage[]
): Promise<SitePagesWhole> {
  if (!pages.some((page) => isDrawnIn(locale, page))) {
    return () => false
  }
  const [layout, postsOpen] = await Promise.all([
    publishedLayout(container, null, locale),
    pages.includes("blog") && isDrawnIn(locale, "blog")
      ? hasLivePostIn(container, locale)
      : Promise.resolve(false),
  ])
  const whole = (layout as { translation?: { pages?: { shell: boolean; home: boolean } } })
    .translation?.pages
  return openSitePages(whole, postsOpen)
}

/**
 * The storefront's own pages listed, in Turkish and in each turned-on
 * language the index gate opened them in (docs/24 C8), each naming its
 * versions (K8). Pure. Without an open language, exactly the Turkish
 * entries as before languages (K23).
 */
export function siteEntriesFor(
  origin: string,
  pages: readonly SitePage[],
  languages: SiteLanguages,
  whole: Readonly<Record<string, SitePagesWhole>>,
  drawn: Readonly<Record<string, readonly GatedKind[]>> = DRAWN_IN_LANGUAGE
): { tr: SitemapEntry[]; other: Map<string, SitemapEntry[]> } {
  const other = new Map<string, SitemapEntry[]>()
  const tr: SitemapEntry[] = []
  for (const page of pages) {
    const paths: Record<string, string> = { [CATALOG_LOCALE]: SITE_PAGE_PATHS[page]["tr"] ?? "/" }
    for (const locale of languages.locales) {
      const path = SITE_PAGE_PATHS[page][locale]
      if (path && isDrawnIn(locale, page, drawn) && whole[locale]?.(page)) {
        paths[locale] = path
      }
    }
    for (const [locale, path] of Object.entries(paths)) {
      const alternates = hreflangSet({ locale, paths, ...languages })
      const entry: SitemapEntry = {
        loc: new URL(storefrontPathIn(locale, path), origin).href,
        lastmod: null,
        ...(alternates.length > 0 ? { alternates } : {}),
      }
      if (locale === CATALOG_LOCALE) {
        tr.push(entry)
      } else {
        other.set(locale, [...(other.get(locale) ?? []), entry])
      }
    }
  }
  return { tr, other }
}

/**
 * The storefront's own index pages (F18): the home page, the whole
 * catalogue and the category and brand indexes (always there, docs/20),
 * and the blog, the reviews page and the sale page once they have
 * something to show. No date: they change with everything under them.
 * The sale page is Turkish only (a record resolve draws, not yet drawn
 * in another language).
 */
export async function siteEntries(
  container: MedusaContainer,
  origin: string,
  languages: SiteLanguages
): Promise<{ tr: SitemapEntry[]; other: Map<string, SitemapEntry[]> }> {
  const [posts, reviews, sale] = await Promise.all([
    container
      .resolve<ContentModuleService>(CONTENT_MODULE)
      .listContentEntries({ kind: "post", status: "published" }, { select: ["id"], take: 1 }),
    container
      .resolve<ProductReviewsModuleService>(PRODUCT_REVIEWS_MODULE)
      .listProductReviews({ status: "approved" }, { select: ["id"], take: 1 }),
    isAnythingOnSale(container),
  ])
  const pages: SitePage[] = [
    "home",
    "shop",
    "categories",
    "brands",
    ...(posts.length > 0 ? (["blog"] as const) : []),
    ...(reviews.length > 0 ? (["reviews"] as const) : []),
  ]
  const whole = Object.fromEntries(
    await Promise.all(
      languages.locales.map(
        async (locale) => [locale, await wholeSitePages(container, locale, pages)] as const
      )
    )
  )
  const listed = siteEntriesFor(origin, pages, languages, whole)
  // Noindex while nothing is on sale (adr/0019 ek 2026-11-03)
  return {
    tr: [...listed.tr, ...(sale ? [{ loc: `${origin}${SALE_PATH}`, lastmod: null }] : [])],
    other: listed.other,
  }
}
