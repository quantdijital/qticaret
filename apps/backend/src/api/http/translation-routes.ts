import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ValidationError } from "../../lib/errors"
import { unsupportedTranslationLocales } from "../../lib/translations/locales"

/**
 * Medusa's translation writes (`POST /admin/translations/batch`, the only
 * admin route that stores one) take any `locale_code`; a translation is
 * kept only in one of the storefront's languages (`lib/translations/locales`).
 * Both the rows it creates and the ones it moves to another language are
 * checked; deletions are not.
 */
export function refuseUnsupportedTranslationLocales(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
): void {
  const body = (req.body ?? {}) as { create?: unknown; update?: unknown }
  const refused = [
    ...unsupportedTranslationLocales(body.create),
    ...unsupportedTranslationLocales(body.update),
  ]
  if (refused.length > 0) {
    next(new ValidationError("translations.locale_unsupported", { field: "locale_code" }))
    return
  }
  next()
}

export const TRANSLATION_ROUTES = [
  {
    matcher: "/admin/translations/batch",
    methods: ["POST" as const],
    middlewares: [refuseUnsupportedTranslationLocales],
  },
]
