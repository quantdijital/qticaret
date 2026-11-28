import { isPrefixedLocale } from "@qticaret/ui/routes"
import type { PrefixedLocale } from "@qticaret/ui/routes"
import type { EdgeSite } from "./edge"

/*
 * The storefront languages a shop turned on (docs/24 B-2), apart from
 * `edge.ts` so the proxy's tests, which stand in for the backend calls,
 * keep the real reading.
 */

const NO_LOCALES: readonly PrefixedLocale[] = []

/**
 * The answer's `storefront_locales`, every entry checked against the route
 * map's languages: anything else (an older backend that does not send it,
 * a malformed value, a language the storefront has no pages for) is none.
 * The backend setting and its panel switch come with B-6.
 */
export function localesOf(raw: unknown): readonly PrefixedLocale[] {
  if (!Array.isArray(raw)) {
    return NO_LOCALES
  }
  const known = raw.filter(
    (value): value is PrefixedLocale => typeof value === "string" && isPrefixedLocale(value)
  )
  return known.length === 0 ? NO_LOCALES : [...new Set(known)]
}

/**
 * The languages whose prefixed addresses the storefront serves (docs/24
 * B-2): none by default, so `/en/...` answers as any unknown address.
 */
export const enabledLocales = (site: EdgeSite): readonly PrefixedLocale[] =>
  site.locales ?? NO_LOCALES
