import type {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { validateAndTransformBody } from "@medusajs/framework/http"
import { ValidationError } from "../../lib/errors"
import { RATE_LIMIT_PROFILES } from "../../lib/security/rate-limit"
import { unsupportedTranslationLocales } from "../../lib/translations/locales"
import { requireUserActor } from "./actor"
import { rateLimit } from "./rate-limit"
import { AdminPostAiTranslation, AdminPostTranslationApprove } from "./translation-ai-validators"

const byUser = {
  identity: (req: MedusaRequest) => (req as AuthenticatedMedusaRequest).auth_context.actor_id,
}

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
  // docs/24 C7: "Yapay zekâyla çevir", signed-in staff only, within the AI text budget
  {
    matcher: "/admin/translations/ai",
    methods: ["POST" as const],
    middlewares: [
      requireUserActor,
      rateLimit(() => RATE_LIMIT_PROFILES.ai_text, byUser),
      validateAndTransformBody(AdminPostAiTranslation),
    ],
  },
  // K14: only a person approves; an API key never does
  {
    matcher: "/admin/translations/approve",
    methods: ["POST" as const],
    middlewares: [requireUserActor, validateAndTransformBody(AdminPostTranslationApprove)],
  },
]
