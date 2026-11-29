/**
 * How a search engine asks for a page, and what no answer may do with it
 * (docs/24 §7 K2, K4, K6, K24; §9.1). One table for the unit test
 * (`src/__tests__/seo-googlebot.spec.ts`) and the live smoke run
 * (`e2e/seo-smoke`): Googlebot sends no Accept-Language and no cookie and
 * crawls from the US (docs/26 §6), so a page must answer every variant
 * below as it answers the bare one: same status, same body, no redirect,
 * no language in `Vary`, no hreflang in an HTTP `Link` header.
 *
 * No imports: the smoke script loads this file under Node's own type stripping.
 */

export const GOOGLEBOT_UA =
  "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"

export interface CrawlVariant {
  /** Short, for the result table. */
  name: string
  /** On top of Googlebot's user agent. */
  headers: Record<string, string>
}

/** The first is the baseline: Googlebot as it crawls, nothing else. */
export const CRAWL_VARIANTS: readonly CrawlVariant[] = [
  { name: "bot", headers: {} },
  { name: "al-tr", headers: { "accept-language": "tr-TR,tr;q=0.9" } },
  { name: "al-en", headers: { "accept-language": "en-US,en;q=0.9" } },
  // The names a language or currency cookie usually takes (next-intl's, generic ones)
  { name: "cookie-en", headers: { cookie: "NEXT_LOCALE=en; locale=en; lang=en; currency=usd" } },
  // The Medusa store's language header (docs/24 PR 0-2): ignored by the storefront
  { name: "medusa-en", headers: { "x-medusa-locale": "en" } },
  // The storefront's internal language header (docs/24 B-2): the proxy's only, a visitor's dropped
  { name: "qt-locale-en", headers: { "x-qt-locale": "en" } },
  // A proxy header a visitor can forge (docs/26 §6: next-intl wrote hreflang to it)
  {
    name: "fwd-host",
    headers: { "x-forwarded-host": "evil.example", "x-forwarded-proto": "http" },
  },
]

/** Request headers a page's answer must not vary by (K24). */
export const FORBIDDEN_VARY = ["accept-language", "cookie"] as const

/** The forbidden names in a `Vary` header, lower case; `*` varies by everything. */
export function forbiddenVary(vary: string | null): string[] {
  const names = (vary ?? "")
    .split(",")
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean)
  return names.filter(
    (name) => name === "*" || (FORBIDDEN_VARY as readonly string[]).includes(name)
  )
}

/**
 * An HTTP `Link` header that names a language version (K6: hreflang only in
 * the HTML's head). Next's own preload links (`rel=preload`) are allowed.
 */
export function hasAlternateLink(link: string | null): boolean {
  return link !== null && /rel="?alternate|hreflang=/i.test(link)
}
