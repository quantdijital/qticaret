import type { RequestPath } from "../../../lib/seo/redirects"
import { CATALOG_LOCALE } from "../../catalog/entity-paths"

/**
 * A cached resolve answer's key: the language the registry was read in,
 * then the path and query (docs/24 §5 row 6). Only Turkish is read until
 * F19 B, so every key starts `tr|`; a second language never shares an answer.
 */
export const resolutionKey = (request: RequestPath, locale: string = CATALOG_LOCALE): string =>
  `${locale}|${request.path}?${request.query.toString()}`
