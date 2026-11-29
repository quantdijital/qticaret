import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { translationLocaleOf } from "../../../../../../lib/translations/locales"
import { saveLegalTranslationWorkflow } from "../../../../../../workflows/legal/save-translation"
import { legalTranslation } from "../../../../../../workflows/legal/translations"
import { kindOf } from "../../../kind"
import type { AdminPostLegalTranslationType } from "../../../validators"

const localeOf = (req: { params: unknown }) =>
  translationLocaleOf((req.params as Record<string, string | undefined>)["locale"])

/**
 * GET /admin/legal-documents/:kind/translations/:locale (docs/24 E1): the
 * kind in a language: the Turkish version in force, its row in that
 * language, the language's text for an earlier version, whether a starter
 * exists. 400 for the default language or an unknown one.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const kind = kindOf(req)
  res.json({ translation: await legalTranslation(req.scope, kind, localeOf(req)) })
}

/**
 * POST /admin/legal-documents/:kind/translations/:locale: the text in that
 * language for the Turkish version in force, approved unless kept a draft
 * or sent for review; 409 while nothing Turkish is published.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostLegalTranslationType>,
  res: MedusaResponse
): Promise<void> {
  const kind = kindOf(req)
  const locale = localeOf(req)
  const { result } = await saveLegalTranslationWorkflow(req.scope).run({
    input: {
      kind,
      locale,
      title: req.validatedBody.title,
      body: req.validatedBody.body,
      ...(req.validatedBody.translation_status
        ? { translation_status: req.validatedBody.translation_status }
        : {}),
      actor_id: req.auth_context.actor_id || null,
    },
  })
  res.json({
    translation: {
      id: result.id,
      version: result.version,
      locale,
      translation_status: result.translation_status,
    },
  })
}
