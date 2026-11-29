import { validateAndTransformBody, validateAndTransformQuery } from "@medusajs/framework/http"
import type {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { ValidationError } from "../../lib/errors"
import { RATE_LIMIT_PROFILES } from "../../lib/security/rate-limit"
import type { RateLimitProfile } from "../../lib/security/rate-limit"
import { invalidCoreTranslationField } from "../../lib/translations/core"
import { unsupportedTranslationLocales } from "../../lib/translations/locales"
import { clearTranslationSummaryCache } from "../../workflows/translations/status/summary-cache"
import {
  AdminGetTranslationStatus,
  AdminGetTranslationSummary,
} from "../admin/translations/status/validators"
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
  res: MedusaResponse,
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
  // Medusa checks the values' shape only: they reach pages, structured data and feeds
  const invalid =
    invalidCoreTranslationField(body.create) ?? invalidCoreTranslationField(body.update)
  if (invalid) {
    next(new ValidationError("translations.value_invalid", { field: invalid }))
    return
  }
  // The panel's missing list is measured again after a write: once more when
  // the write is done, so a list read while it ran is not kept stale
  clearTranslationSummaryCache()
  res.once("finish", clearTranslationSummaryCache)
  next()
}

/**
 * The missing list scans every record of a kind (a minute's cache
 * aside): a staff member's reads are bounded on their own, past the
 * admin API's general limit.
 */
const SUMMARY: RateLimitProfile = {
  name: "translation_summary",
  perIdentityAnyIp: { max: 30, windowMs: 60 * 1000 },
}

const perStaff = (profile: RateLimitProfile) =>
  rateLimit(() => profile, {
    identity: (req) => (req as Partial<AuthenticatedMedusaRequest>).auth_context?.actor_id,
  })

export const TRANSLATION_ROUTES = [
  {
    matcher: "/admin/translations/batch",
    methods: ["POST" as const],
    middlewares: [refuseUnsupportedTranslationLocales],
  },
  // docs/24 C6: the panel's completeness badge and its "Eksik çeviriler" list
  {
    matcher: "/admin/translations/status",
    methods: ["GET" as const],
    middlewares: [validateAndTransformQuery(AdminGetTranslationStatus, {})],
  },
  {
    matcher: "/admin/translations/summary",
    methods: ["GET" as const],
    middlewares: [perStaff(SUMMARY), validateAndTransformQuery(AdminGetTranslationSummary, {})],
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
