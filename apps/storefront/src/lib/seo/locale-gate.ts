import type { Metadata } from "next"
import { LOCALIZED_PAGE_KINDS } from "@qticaret/types/locale"
import { LOCALE_FORMATS } from "@qticaret/ui/lib/locale"
import { ROUTE_DEFAULT_LOCALE, isPrefixedLocale, routeTo } from "@qticaret/ui/routes"
import type { RouteLocale } from "@qticaret/ui/routes"

/**
 * The index gate of the storefront's own pages (docs/24 §3 C8, K7, K10,
 * K17, K18; the backend's `lib/seo/locale-gate.ts` gates records): a page
 * in another language is indexed, carries its own canonical and is in the
 * hreflang set only when the shop turned the language on, the storefront
 * draws that page wholly in it (`LOCALIZED_PAGE_KINDS`: of its own pages,
 * the blog index, while a post is open there) and
 * its design is whole there (`isPageComplete`). Otherwise it stays as in
 * phase B: no canonical, `noindex,follow`; and the Turkish page names no
 * other language. Pure: the caller reads the shop and the design.
 */

/** The storefront's own pages that carry a canonical, by their route key. */
export const SITE_PAGES = ["home", "shop", "categories", "brands", "blog", "reviews"] as const
export type SitePage = (typeof SITE_PAGES)[number]

export const isSitePage = (value: string): value is SitePage =>
  (SITE_PAGES as readonly string[]).includes(value)

type Drawn = Readonly<Record<string, readonly string[]>>

/** Whether the storefront draws `kind` (a route key or a record's type) wholly in `locale`. */
export function isDrawnIn(locale: string, kind: string, drawn: Drawn = LOCALIZED_PAGE_KINDS) {
  if (locale === ROUTE_DEFAULT_LOCALE) {
    return true
  }
  return Object.hasOwn(drawn, locale) && (drawn[locale] ?? []).includes(kind)
}

export interface SiteGate {
  /** The storefront's own page drawn. */
  page: SitePage
  /** The language it is drawn in. */
  locale: RouteLocale
  /** The languages besides the default the page is open in (gate passed), in the shop's order. */
  open: readonly RouteLocale[]
  /** The shop's x-default choice (`hreflang_x_default`); null: the first open language. */
  xDefault: string | null
}

/** The address of `page` in `locale` on the canonical's host, with the canonical's query (K18: page N ↔ page N). */
function urlIn(canonical: URL, page: SitePage, locale: RouteLocale): string {
  return `${canonical.origin}${routeTo(page, locale)}${canonical.search}`
}

/**
 * The page's hreflang set, by code: its default-language and open
 * versions (itself among them), one x-default (K17); null with fewer
 * than two or when the page is not open in its own language. Only beside
 * an indexable page's own canonical (K7): none for a narrowed list.
 */
export function siteHreflang(
  gate: SiteGate,
  canonical: string,
  robots: string
): Record<string, string> | null {
  if (robots !== "index,follow" || gate.open.length === 0) {
    return null
  }
  if (gate.locale !== ROUTE_DEFAULT_LOCALE && !gate.open.includes(gate.locale)) {
    return null
  }
  const url = new URL(canonical)
  const members: RouteLocale[] = [ROUTE_DEFAULT_LOCALE, ...gate.open]
  const links = Object.fromEntries(
    members.map((locale) => [LOCALE_FORMATS[locale].lang, urlIn(url, gate.page, locale)])
  )
  const target =
    gate.xDefault !== null && (members as string[]).includes(gate.xDefault)
      ? (gate.xDefault as RouteLocale)
      : gate.open[0]
  return target ? { ...links, "x-default": urlIn(url, gate.page, target) } : links
}

const canonicalOf = (metadata: Metadata): string | null => {
  const canonical = metadata.alternates?.canonical
  if (typeof canonical === "string") {
    return canonical
  }
  return canonical instanceof URL ? canonical.href : null
}

/**
 * A storefront page's metadata through the gate. The default language's
 * page: as it was, plus hreflang where another language is open (K23: the
 * only change). Another language's open page: its own canonical and
 * `og:url`, its robots, the set. A closed one: phase B's (no canonical,
 * no `og:url`, `noindex,follow`). `og:locale` is the page's language (K9).
 */
export function gatedMetadata(metadata: Metadata, gate: SiteGate): Metadata {
  const canonical = canonicalOf(metadata)
  const robots = typeof metadata.robots === "string" ? metadata.robots : ""
  const languages = canonical ? siteHreflang(gate, canonical, robots) : null
  if (gate.locale === ROUTE_DEFAULT_LOCALE) {
    return languages && canonical ? { ...metadata, alternates: { canonical, languages } } : metadata
  }
  const og = LOCALE_FORMATS[gate.locale].og
  const openGraph = metadata.openGraph ? { ...metadata.openGraph, locale: og } : null
  if (languages && canonical) {
    const own = urlIn(new URL(canonical), gate.page, gate.locale)
    return {
      ...metadata,
      alternates: { canonical: own, languages },
      openGraph: openGraph ? { ...openGraph, url: own } : null,
    }
  }
  return closedMetadata(metadata, gate.locale)
}

/** Phase B's page in another language: no canonical, no `og:url`, `noindex,follow`. */
export function closedMetadata(metadata: Metadata, locale: RouteLocale): Metadata {
  if (!isPrefixedLocale(locale)) {
    return metadata
  }
  const openGraph = metadata.openGraph
    ? { ...metadata.openGraph, locale: LOCALE_FORMATS[locale].og }
    : null
  if (openGraph) {
    delete openGraph.url
  }
  return { ...metadata, alternates: null, openGraph, robots: "noindex,follow" }
}
