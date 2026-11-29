import "server-only"
import { headers } from "next/headers"
import { cache } from "react"
import type { Translate } from "@qticaret/ui"
import { ROUTE_DEFAULT_LOCALE, isPrefixedLocale } from "@qticaret/ui/routes"
import type { RouteLocale } from "@qticaret/ui/routes"
import { LOCALE_HEADER } from "@/lib/seo/locale-prefix"
import { withCurrency, wordsIn } from "."

/**
 * The language this request is drawn in (docs/24 B-3): the proxy's
 * `x-qt-locale` (only the proxy sets it, after deleting the visitor's;
 * B-2), checked against the language list; the default (Turkish) for an
 * unprefixed address. Never a cookie nor `Accept-Language` (K2, K24): the
 * address alone decides. Once per request (pages, the frame, metadata and
 * the actions it serves ask the same).
 */
export const requestLocale = cache(async (): Promise<RouteLocale> => {
  let value: string
  try {
    value = (await headers()).get(LOCALE_HEADER) ?? ""
  } catch (error) {
    // Outside a request (a unit test calling an action or a view): the default language.
    // Anything else Next throws (its own render signals) goes on as it came.
    if (error instanceof Error && error.message.includes("outside a request scope")) {
      return ROUTE_DEFAULT_LOCALE
    }
    throw error
  }
  return isPrefixedLocale(value) ? value : ROUTE_DEFAULT_LOCALE
})

/**
 * The request's words (`Translate.locale` says which), pricing in the
 * URL's market (`Translate.currency`, docs/24 D1-5): a Turkish page asks
 * nothing more and is lira; a prefixed one is its market's (lira until the
 * shop sells abroad). A cart's or order's view prices in its own currency.
 */
export const requestT = cache(async (): Promise<Translate> => {
  const locale = await requestLocale()
  const words = wordsIn(locale)
  if (locale === ROUTE_DEFAULT_LOCALE) {
    return words
  }
  // Loaded only for a prefixed page: the market reads the backend, and a Turkish page never does
  const { requestMarket } = await import("../store-api/market")
  const market = await requestMarket().catch(() => null)
  return withCurrency(words, market?.currency)
})
