import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

/**
 * The Store API's language comes from the URL alone (docs/24 §5 row 6,
 * §7 K24): `?locale=en`, never a header. Medusa 2.22's `applyLocale`
 * (framework `http/middlewares/apply-locale.js`, mounted on `/store`
 * before our middlewares) takes `?locale=` first, then `x-medusa-locale`;
 * Accept-Language it never reads. A response a shared cache keeps by its
 * URL must not vary by a header the cache does not see, so here, after
 * Medusa, a locale that came from the header is taken back and the header
 * dropped. Admin routes keep Medusa's behaviour.
 */
export const LOCALE_HEADER = "x-medusa-locale"

/** Whether the request target (`/store/products?locale=en`) names a locale in its query. */
export function hasLocaleQuery(target: string): boolean {
  const mark = target.indexOf("?")
  if (mark === -1) {
    return false
  }
  // As Medusa reads it: an empty `?locale=` names none, and the header would have answered
  return (new URLSearchParams(target.slice(mark + 1)).get("locale") ?? "") !== ""
}

// Typed as strings, but absent on hand-built requests
const targetOf = (req: MedusaRequest): string => {
  const fields = req as { originalUrl?: string; url?: string }
  return fields.originalUrl ?? fields.url ?? ""
}

/** Keeps the request's locale only when the URL's query gave it. */
export function localeFromQueryOnly(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
): void {
  // Node keeps incoming header names lower-cased
  delete req.headers["x-medusa-locale"]
  if (!hasLocaleQuery(targetOf(req))) {
    delete (req as { locale?: string }).locale
  }
  next()
}
