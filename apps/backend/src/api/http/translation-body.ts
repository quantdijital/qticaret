import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { validateAndTransformBody } from "@medusajs/framework/http"
import type { z } from "@medusajs/framework/zod"
import { ValidationError } from "../../lib/errors"
import { CATALOG_LOCALE } from "../../lib/seo/locales"
import { TRANSLATION_MODELS, contentLocaleOf } from "../../lib/translations"
import type { TranslationModel } from "../../lib/translations"

type Middleware = (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => unknown

/**
 * Validates a save's body by its language (`?locale=`, adr/0089 §6): none
 * (or the default) is the Turkish save, checked as before; another
 * language takes only the model's translated fields and a review state,
 * any other field refused by name; an unknown language is refused.
 */
export function validateBodyByLocale(
  model: TranslationModel,
  source: Middleware,
  translation: z.ZodType
): Middleware {
  const forTranslation = validateAndTransformBody(translation) as unknown as Middleware
  const allowed = new Set<string>([...TRANSLATION_MODELS[model].fields, "translation_status"])
  return (req, res, next) => {
    let locale: string
    try {
      locale = contentLocaleOf(req.query["locale"])
    } catch (error) {
      next(error)
      return
    }
    if (locale === CATALOG_LOCALE) {
      return source(req, res, next)
    }
    const body = (req.body ?? {}) as Record<string, unknown>
    const refused = Object.keys(body).find((field) => !allowed.has(field))
    if (refused !== undefined) {
      next(new ValidationError("translation.field_not_translatable", { field: refused }))
      return
    }
    return forTranslation(req, res, next)
  }
}
