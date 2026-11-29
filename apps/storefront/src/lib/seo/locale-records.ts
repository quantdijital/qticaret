import type { Resolution } from "@qticaret/types"
import type { PrefixedLocale } from "@qticaret/ui/routes"
import { resolvesAt } from "./paths"

/**
 * What a record's address under a turned-on language is (docs/24 §3 C8,
 * K10, K11): the language's own registry answers it (`?locale=`), never the
 * Turkish one. A page lives there only once the index gate opened it (the
 * backend says not found otherwise); its slug's old path moves within the
 * language. The proxy draws a found page by the catch-all route at the
 * path without the prefix, the language in `x-qt-locale`.
 */
export type LocaleRecord =
  | { kind: "page"; rest: string }
  | { kind: "redirect"; location: string; status: 301 | 302 | 307 | 308 }
  | { kind: "gone" }
  | { kind: "missing" }

/** `/en/product/x` → `/product/x`; the address's first segment is the language's (any case). */
const restOf = (pathname: string): string => `/${pathname.split("/").slice(2).join("/")}`

/** The backend's location (a registry path, its query kept) under the language's prefix. */
export const prefixedLocation = (locale: PrefixedLocale, location: string): string =>
  location.startsWith("/") ? `/${locale}${location === "/" ? "" : location}` : location

/**
 * The record at a prefixed `pathname` that is none of the route map's
 * pages. `resolve` asks the language's registry (null: the backend failed,
 * the page then asks again and shows its error). A path the storefront
 * itself serves (its own pages, `/`) is no record's: missing.
 */
export async function localeRecordOf(
  pathname: string,
  search: string,
  locale: PrefixedLocale,
  resolve: (path: string) => Promise<Resolution | null>
): Promise<LocaleRecord> {
  const rest = restOf(pathname)
  if (!resolvesAt(rest, "")) {
    return { kind: "missing" }
  }
  const answer = await resolve(`${rest}${search}`)
  switch (answer?.type) {
    case undefined:
    case "entity":
      return { kind: "page", rest }
    case "redirect":
      return {
        kind: "redirect",
        location: prefixedLocation(locale, answer.location),
        status: answer.status,
      }
    case "gone":
      return { kind: "gone" }
    case "not_found":
      return { kind: "missing" }
  }
}
