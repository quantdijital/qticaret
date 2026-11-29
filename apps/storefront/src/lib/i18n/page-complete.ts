import type { StoreLayout } from "@qticaret/types"
import { ROUTE_DEFAULT_LOCALE } from "@qticaret/ui/routes"
import type { RouteLocale } from "@qticaret/ui/routes"

/**
 * Whether a page's design is whole in a language (adr/0089 Ek C5, docs/24
 * K10): the C8 index gate asks before a page in another language is
 * indexed, listed in hreflang or in the sitemap. The design's part only:
 * the header, the footer and the shared settings (every page's) and the
 * page's own sections; a record's own texts (product, category, content
 * page) are their models' (C4) and checked there.
 */

/** A page drawn from the design: a page group's, a content page by its id, or the frame alone (`shell`: a storefront page with no sections of its own). */
export type DesignPage = "home" | "product" | "category" | "shell" | { page_id: string }

/**
 * The check on a design already read in `locale`. The default language is
 * always whole (it is the source). An answer without `translation` (a
 * backend before C5, or one asked in another language) is not whole: no
 * page in another language is indexed on a guess.
 */
export function isLayoutPageComplete(
  layout: Pick<StoreLayout, "translation">,
  locale: RouteLocale,
  page: DesignPage
): boolean {
  if (locale === ROUTE_DEFAULT_LOCALE) {
    return true
  }
  const translation = layout.translation
  if (translation?.locale !== locale) {
    return false
  }
  const { pages } = translation
  if (!pages.shell) {
    return false
  }
  // A content page with no sections of its own draws only the shell from the design
  if (page === "shell") {
    return true
  }
  return typeof page === "string" ? pages[page] : (pages.pages[page.page_id] ?? true)
}
