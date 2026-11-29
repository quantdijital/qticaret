import type { RequestPath } from "../../../lib/seo/redirects"
import { CATALOG_LOCALE } from "../../../lib/seo/locales"

/**
 * A cached resolve answer's key: the language the registry was read in,
 * then the path and query (docs/24 §5 row 6), so one language never gets
 * another's answer. The caller checks `locale` against the storefront's
 * languages first (`resolveStorefrontPath`): a key is never built from a
 * value a visitor made up.
 */
export const resolutionKey = (request: RequestPath, locale: string = CATALOG_LOCALE): string =>
  `${locale}|${request.path}?${request.query.toString()}`
