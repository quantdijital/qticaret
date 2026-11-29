import { ROUTE_DEFAULT_LOCALE } from "@qticaret/ui/routes"
import type { RouteLocale } from "@qticaret/ui/routes"
import type { EntityType, Resolution } from "@qticaret/types"

/** What the preview asks to find a record's page (the Store API's, in `preview-language-reads.ts`). */
export interface PreviewReads {
  /** The path in the request's language registry (`/store/seo/resolve`, `?locale=` added). */
  resolve: (path: string) => Promise<Resolution>
  /** The path in the default language's registry: the theme editor's samples are Turkish. */
  resolveDefault: (path: string) => Promise<Resolution>
  /** The record's address in the request's language (prefixed, `pathsOf`); null: it has none. */
  pathOf: (type: EntityType, id: string) => Promise<string | null>
}

/** `/en/knife` → `/knife`: a language's registry keeps its paths without the prefix. */
export function withoutPrefix(path: string, locale: RouteLocale): string {
  if (locale === ROUTE_DEFAULT_LOCALE) {
    return path
  }
  const root = `/${locale}`
  if (path === root) {
    return "/"
  }
  return path.startsWith(`${root}/`) ? path.slice(root.length) : path
}

/**
 * The record a design preview's `?sayfa=` shows, and the address it is
 * drawn at (adr/0049; in another language adr/0089 Ek C5). In Turkish the
 * path is resolved as it is, as before. In another language the frame may
 * name the page by its address there (a link followed, `/en/knife`) or by
 * the theme editor's Turkish sample (`/urun/bicak`): the language's own
 * address is tried first, then the Turkish record's address in the
 * language. A record with none there is not a page in it: the answer is
 * the language's (not found), and the preview shows the draft's home page,
 * never the Turkish page under the English frame (K22).
 */
export async function previewResolution(
  url: URL,
  locale: RouteLocale,
  reads: PreviewReads
): Promise<{ page: Resolution; url: URL }> {
  if (locale === ROUTE_DEFAULT_LOCALE) {
    return { page: await reads.resolve(`${url.pathname}${url.search}`), url }
  }
  const at = (pathname: string) => {
    const next = new URL(url)
    next.pathname = pathname
    return next
  }
  const own = at(withoutPrefix(url.pathname, locale))
  const page = await reads.resolve(`${own.pathname}${own.search}`)
  if (page.type === "entity") {
    return { page, url: own }
  }
  const turkish = await reads.resolveDefault(`${url.pathname}${url.search}`)
  const there =
    turkish.type === "entity" ? await reads.pathOf(turkish.entity_type, turkish.entity_id) : null
  if (!there) {
    return { page, url: own }
  }
  const found = at(withoutPrefix(there, locale))
  return { page: await reads.resolve(`${found.pathname}${found.search}`), url: found }
}
