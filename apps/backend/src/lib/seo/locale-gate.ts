import { CATALOG_LOCALE, STOREFRONT_LOCALES } from "./locales"

/**
 * The index gate of another storefront language (docs/24 §3 C8, §5 row 3,
 * §7 K10, K22): a page in a language is shown to search engines (indexed,
 * in hreflang and the sitemap) one page at a time, never the whole
 * language at once. A page passes when all hold:
 *
 * 1. the shop turned the language on (`seo.storefront_locales`, the panel's
 *    "İngilizce vitrin" switch: the only switch there is);
 * 2. the storefront draws that kind of page wholly in the language
 *    (`DRAWN_IN_LANGUAGE`: its data too, not only the theme's words);
 * 3. the page has an address there (a record's url-registry path; a
 *    storefront page's is the route map's);
 * 4. its texts are whole and approved there (a record's language row,
 *    `servedTranslations`; a storefront page's design, `layoutPagesComplete`).
 *
 * Any other page in the language is a 404 (a record) or `noindex` (the
 * storefront's own pages), in no hreflang set and in no sitemap. Pure.
 */

/** The storefront's own pages that carry a canonical (the route map's keys). */
export const SITE_PAGES = ["home", "shop", "categories", "brands", "blog", "reviews"] as const
export type SitePage = (typeof SITE_PAGES)[number]

/** A kind of page: one of the storefront's own (`SitePage`, `legal`), or a record's url-registry entity type. */
export type GatedKind = string

/**
 * The kinds of page the storefront draws wholly in each language besides
 * Turkish: kept equal to `LOCALIZED_PAGE_KINDS` in `@qticaret/types`
 * source, adr/0061 Ek C10) by `locale-gate.unit.spec.ts`. English draws
 * products, categories, collections, brands, facet landing pages, blog
 * posts, blog archives, authors, content pages, and the blog index while a
 * post is open there (their data read with `?locale=en`, texts the language
 * lacks left out, docs/24 K22; a content page's sections are its design's
 * in the language, whole there). The PR
 * that makes a kind whole in a language adds it here and there; the gate
 * then opens its finished pages.
 */
export const DRAWN_IN_LANGUAGE: Readonly<Record<string, readonly GatedKind[]>> = {
  en: [
    "product",
    "product_category",
    "product_collection",
    "brand",
    "landing",
    "post",
    "post_category",
    "post_tag",
    "post_author",
    "blog",
    "page",
  ],
}

/** Whether the storefront draws `kind` wholly in `locale` (Turkish: always). */
export function isDrawnIn(
  locale: string,
  kind: GatedKind,
  drawn: Readonly<Record<string, readonly GatedKind[]>> = DRAWN_IN_LANGUAGE
): boolean {
  if (locale === CATALOG_LOCALE) {
    return true
  }
  return Object.hasOwn(drawn, locale) && (drawn[locale] ?? []).includes(kind)
}

/**
 * The languages besides Turkish the shop turned on, each one the
 * storefront knows (the gate's first condition), in the shop's order, once.
 */
export function enabledLanguages(enabled: readonly string[] | undefined): string[] {
  return [...new Set(enabled ?? [])].filter(
    (locale) => locale !== CATALOG_LOCALE && STOREFRONT_LOCALES.includes(locale)
  )
}

export interface GateInput {
  /** The page's language. */
  locale: string
  /** The shop's turned-on languages (`seo.storefront_locales`). */
  enabled: readonly string[] | undefined
  kind: GatedKind
  /** Whether the page has an address in the language. */
  hasPath: boolean
  /** Whether its texts are whole (and, for a record, approved) in the language. */
  complete: boolean
  drawn?: Readonly<Record<string, readonly GatedKind[]>>
}

/** The gate (the four conditions above); Turkish pages are not gated here. */
export function isOpenInLanguage({
  locale,
  enabled,
  kind,
  hasPath,
  complete,
  drawn = DRAWN_IN_LANGUAGE,
}: GateInput): boolean {
  if (locale === CATALOG_LOCALE) {
    return true
  }
  return (
    enabledLanguages(enabled).includes(locale) &&
    isDrawnIn(locale, kind, drawn) &&
    hasPath &&
    complete
  )
}

/**
 * The languages (Turkish first) a record kind may be gated open in: the
 * turned-on ones the storefront draws it in. None besides Turkish: no
 * registry or translation read is needed.
 */
export function gatedLanguagesOf(
  enabled: readonly string[] | undefined,
  kind: GatedKind,
  drawn: Readonly<Record<string, readonly GatedKind[]>> = DRAWN_IN_LANGUAGE
): string[] {
  return enabledLanguages(enabled).filter((locale) => isDrawnIn(locale, kind, drawn))
}

/**
 * The storefront's own pages' addresses by language, without the language's
 * prefix (as a registry path is kept): the route map's (`packages/ui/src/routes.ts`,
 * not imported, adr/0061 Ek C10), held equal by `locale-gate.unit.spec.ts`.
 */
export const SITE_PAGE_PATHS: Readonly<Record<SitePage, Readonly<Record<string, string>>>> = {
  home: { tr: "/", en: "/" },
  shop: { tr: "/magaza", en: "/shop" },
  categories: { tr: "/kategoriler", en: "/categories" },
  brands: { tr: "/markalar", en: "/brands" },
  blog: { tr: "/blog", en: "/blog" },
  reviews: { tr: "/yorumlar", en: "/reviews" },
}

/** The design parts a storefront page draws (`LayoutPagesComplete`): the frame, and the home page its own. */
export function isSitePageWhole(
  pages: { shell: boolean; home: boolean } | null | undefined,
  page: SitePage
): boolean {
  if (!pages?.shell) {
    return false
  }
  return page === "home" ? pages.home : true
}
