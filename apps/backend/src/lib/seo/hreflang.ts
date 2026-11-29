import { hreflangCode } from "./iso-codes"
import { CATALOG_LOCALE, STOREFRONT_LOCALES, storefrontPathIn } from "./locales"

/**
 * A page's language versions (docs/24 §5 row 7, §7 K6–K8, K10, K16, K17):
 * one link per language the page is published in, itself included, and
 * one `x-default`. Every page of the set builds the same set from the same
 * registry rows, so the links are reciprocal by construction. Pure: the
 * caller reads the registry and the shop's settings.
 */

export interface HreflangLink {
  /** An hreflang value (`tr`, `en`, `x-default`). */
  locale: string
  /** Absolute, on the canonical host. */
  url: string
}

export const X_DEFAULT = "x-default"

// A path on the shop's own host: one leading slash, never `//host` nor a backslash
const isSitePath = (path: string): boolean => /^\/(?![/\\])/.test(path) && !path.includes("\\")

/**
 * The languages search engines may be shown besides Turkish (docs/24 §3
 * B): none during phase B, whatever the shop turned on, because every
 * `/en` page is `noindex` until C8 opens a language (its finished pages
 * then); a link to a `noindex` page breaks the cluster. C8 adds the
 * language here or replaces this with the page's own completeness.
 */
const OPEN_FOR_INDEXING: readonly string[] = []

/**
 * The shop's turned-on languages (`seo.storefront_locales`) that hreflang
 * and the sitemap may name; a settings answer without the list, none.
 */
export const hreflangLocales = (enabled: readonly string[] | undefined): string[] =>
  (enabled ?? []).filter((locale) => OPEN_FOR_INDEXING.includes(locale))

export interface HreflangInput {
  /** The page's own language. */
  locale: string
  /** The page's active registry path (no language prefix) in each language that has one. */
  paths: Readonly<Record<string, string>>
  /** The languages the set may name besides Turkish (`hreflangLocales`). */
  locales: readonly string[]
  /** The shop's "x-default target" (`seo.hreflang_x_default`); null: automatic. */
  xDefault: string | null
  /** The canonical host; none: no set (the URLs must be absolute). */
  host: string | null
}

/**
 * The language `x-default` points at (K17): the shop's choice when the page
 * is published in it, else the first language besides Turkish (English),
 * else none.
 */
export function xDefaultOf(members: readonly string[], setting: string | null): string | null {
  if (setting !== null && members.includes(setting)) {
    return setting
  }
  return members.find((locale) => locale !== CATALOG_LOCALE) ?? null
}

/**
 * The page's hreflang set: empty unless it is published in at least two of
 * the languages that may be named, its own among them (a Turkish-only shop
 * has none, K10). A language without a valid ISO code, or not one of the
 * storefront's, is never named; each code names one URL (K16).
 */
export function hreflangSet({
  locale,
  paths,
  locales,
  xDefault,
  host,
}: HreflangInput): HreflangLink[] {
  if (!host) {
    return []
  }
  const members: { locale: string; code: string; path: string }[] = []
  for (const candidate of new Set([CATALOG_LOCALE, ...locales])) {
    const code = STOREFRONT_LOCALES.includes(candidate) ? hreflangCode(candidate) : null
    const path = Object.hasOwn(paths, candidate) ? paths[candidate] : undefined
    if (code && path && isSitePath(path) && !members.some((member) => member.code === code)) {
      members.push({ locale: candidate, code, path })
    }
  }
  if (members.length < 2 || !members.some((member) => member.locale === locale)) {
    return []
  }
  const links = members.map((member) => ({
    locale: member.code,
    url: new URL(storefrontPathIn(member.locale, member.path), `https://${host}`).href,
  }))
  const target = xDefaultOf(
    members.map((member) => member.locale),
    xDefault
  )
  const fallback = links[members.findIndex((member) => member.locale === target)]
  return fallback ? [...links, { locale: X_DEFAULT, url: fallback.url }] : links
}

/**
 * A page's set as its `seo` object prints it (K7): only on an indexable
 * page whose canonical is its own URL in its own language; a page that
 * names another canonical, or asks not to be indexed, is in no cluster.
 */
export function pageHreflang(
  input: HreflangInput,
  canonical: string | null,
  robots: string
): HreflangLink[] {
  if (!canonical || robots !== "index,follow") {
    return []
  }
  const set = hreflangSet(input)
  const self = set.find((link) => link.locale === hreflangCode(input.locale))
  return self?.url === canonical ? set : []
}
