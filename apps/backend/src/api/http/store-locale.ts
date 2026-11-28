import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ValidationError } from "../../lib/errors"
import { storefrontLocaleOf } from "../../lib/seo/locales"

/**
 * The Store API's language comes from the URL alone (docs/24 §5 row 6,
 * §7 K24): `?locale=en`, never a header. Medusa 2.22's `applyLocale`
 * (framework `http/middlewares/apply-locale.js`, mounted on `/store`
 * before our middlewares) takes `req.query.locale` when truthy, then
 * `x-medusa-locale`; Accept-Language it never reads. A response a shared
 * cache keeps by its URL must not vary by a header the cache does not see,
 * so here, after Medusa, a locale that came from the header is taken back
 * and the header dropped. Admin routes keep Medusa's behaviour.
 */
export const LOCALE_HEADER = "x-medusa-locale"

export type QueryParser = (query: string) => Record<string, unknown>

/**
 * Whether Medusa took the locale from the query of `target`
 * (`/store/products?locale=en`). `applyLocale` deletes `req.query.locale`
 * once read, so the query is parsed again here with the app's own parser
 * (Express's `query parser fn`, the one that built `req.query`, its
 * parameter cap included) and tested as Medusa tests it: truthy. Without
 * that parser the app parses no query, so no locale came from one.
 */
export function hasLocaleQuery(target: string, parse: QueryParser | undefined): boolean {
  const mark = target.indexOf("?")
  if (mark === -1 || typeof parse !== "function") {
    return false
  }
  return Boolean(parse(target.slice(mark + 1))["locale"])
}

// Typed as strings, but absent on hand-built requests
const targetOf = (req: MedusaRequest): string => {
  const fields = req as { originalUrl?: string; url?: string }
  return fields.originalUrl ?? fields.url ?? ""
}

const queryParserOf = (req: MedusaRequest): QueryParser | undefined => {
  const app = (req as { app?: { get?: (name: string) => unknown } }).app
  const parse = app?.get?.("query parser fn")
  return typeof parse === "function" ? (parse as QueryParser) : undefined
}

/**
 * The storefront language a Store API call asked for (`?locale=`, read by
 * Medusa into `req.locale`), checked against the storefront's languages
 * (`lib/seo/locales.ts`): none is the default, an unknown one is refused
 * with 400. Not the default instead: the answer would be the Turkish one
 * under a URL a shared cache keeps apart, so any made-up value would open
 * one more entry (docs/24 §7 K24), and a storefront asking in a language
 * the backend does not serve is a mistake to show, not to hide.
 */
export function storefrontLocale(req: MedusaRequest): string {
  const locale = storefrontLocaleOf((req as { locale?: unknown }).locale)
  if (locale === null) {
    throw new ValidationError("seo.locale_invalid", { field: "locale" })
  }
  return locale
}

/** Keeps the request's locale only when the URL's query gave it. */
export function localeFromQueryOnly(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
): void {
  // Node keeps incoming header names lower-cased
  delete req.headers["x-medusa-locale"]
  if (!hasLocaleQuery(targetOf(req), queryParserOf(req))) {
    delete (req as { locale?: string }).locale
  }
  next()
}
