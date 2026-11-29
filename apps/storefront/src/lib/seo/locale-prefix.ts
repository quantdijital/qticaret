import { DEFAULT_LOCALE } from "@qticaret/types/locale"
import { isPrefixedLocale, routeOf, routeTo } from "@qticaret/ui/routes"
import type { PrefixedLocale, RouteKey } from "@qticaret/ui/routes"

/**
 * The internal request header that carries a prefixed address's language
 * from the proxy to the page (docs/24 §3 B "Yönlendirme yöntemi"). Set by
 * the proxy only, after deleting whatever the visitor sent under the name:
 * the URL decides the language, never a header, a cookie or Accept-Language
 * (docs/24 K2, K4, K24).
 */
export const LOCALE_HEADER = "x-qt-locale"

/** A path under a turned-on language's prefix: its language and the rest (`/` for its home). */
export interface PrefixedPath {
  locale: PrefixedLocale
  rest: string
}

/**
 * The language a path's first segment names, among the ones the shop
 * turned on (`enabled`, `enabledLocales`), the segment's case aside (the
 * address is normalised to lower case after); null for any other path. No
 * language turned on: always null, so `/en/...` stays an unknown address.
 */
export function prefixedPathOf(pathname: string, enabled: readonly string[]): PrefixedPath | null {
  if (enabled.length === 0) {
    return null
  }
  const [, first = "", ...rest] = pathname.split("/")
  const locale = first.toLowerCase()
  if (!isPrefixedLocale(locale) || !enabled.includes(locale)) {
    return null
  }
  return { locale, rest: `/${rest.join("/")}` }
}

/** A prefixed address the proxy serves: its language and the Turkish folder route drawing it. */
export interface LocaleRoute {
  locale: PrefixedLocale
  /** The default language's address of the same system page (`/en/cart` → `/sepet`); null: a 404. */
  page: string | null
  /** The route map's key of that system page; null: none (a 404). */
  key: RouteKey | null
}

/**
 * What a normalised path under a turned-on language is (docs/24 §3 B-2):
 * a system page of the route map in that language is drawn by its Turkish
 * folder (`/en/cart` → `/sepet`, `/en/orders/o_1` → `/siparis/o_1`, `/en` →
 * `/`). Anything else is a 404 for now: a record has no address in another
 * language before phase C (English slugs, docs/24 K10), and a route whose
 * Turkish page resolve draws (`isResolved`: the sale page, a blog archive)
 * is a record's page too. Null for a path under no turned-on language.
 */
export function localeRouteOf(
  pathname: string,
  enabled: readonly string[],
  isResolved: (page: string) => boolean
): LocaleRoute | null {
  const prefixed = prefixedPathOf(pathname, enabled)
  if (!prefixed) {
    return null
  }
  const { locale } = prefixed
  const match = routeOf(pathname)
  if (match?.locale !== locale) {
    return { locale, page: null, key: null }
  }
  const draw = routeTo as (key: RouteKey, locale: string, params: Record<string, string>) => string
  const page = draw(match.key, DEFAULT_LOCALE, match.params)
  return isResolved(page) ? { locale, page: null, key: null } : { locale, page, key: match.key }
}
