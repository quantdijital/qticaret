import { ROUTE_DEFAULT_LOCALE, routeOf, routeTo } from "@qticaret/ui/routes"
import type { RouteLocale, RouteParamsArg } from "@qticaret/ui/routes"

/**
 * The address the visitor sees for the page drawn at a folder path
 * (docs/24 B-3): the proxy hands the page its Turkish folder in `x-qt-url`
 * (`/sepet`) and the language apart (`x-qt-locale`); a link back to "here"
 * (a sign-in's `?sonra=`, a return address) must keep the visitor's
 * language, so it is written again in it (`/en/cart`), the query kept.
 * Unchanged in Turkish. A path that is no system page (a record, which
 * has no address in another language before phase C) goes to that
 * language's home page, never out of the language.
 */
export function visitorPath(folderPath: string, locale: RouteLocale): string {
  if (locale === ROUTE_DEFAULT_LOCALE) {
    return folderPath
  }
  const cut = folderPath.search(/[?#]/)
  const pathname = cut === -1 ? folderPath : folderPath.slice(0, cut)
  const rest = cut === -1 ? "" : folderPath.slice(cut)
  const match = routeOf(pathname)
  if (match?.locale !== ROUTE_DEFAULT_LOCALE) {
    return routeTo("home", locale)
  }
  const params = [match.params] as unknown as RouteParamsArg<typeof match.key>
  return `${routeTo(match.key, locale, ...params)}${rest}`
}
