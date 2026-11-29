import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { translationLocaleOf } from "../../../../lib/translations"
import type { TranslationStatusType } from "../../../../workflows/translations/status/entities"
import { translationSummary } from "../../../../workflows/translations/status/summary"
import type { AdminGetTranslationSummaryType } from "../status/validators"

/**
 * The panel's "Eksik çeviriler" (docs/24 §3 C6): per kind of record how
 * many exist in the language and how many do not yet, and a page of the
 * incomplete ones (one kind, or all), measured as the status route does.
 */
export async function GET(
  req: AuthenticatedMedusaRequest<unknown, AdminGetTranslationSummaryType>,
  res: MedusaResponse
): Promise<void> {
  const query = req.validatedQuery as AdminGetTranslationSummaryType
  res.json(
    await translationSummary(req.scope, translationLocaleOf(query.locale), {
      ...(query.entity_type ? { entity_type: query.entity_type as TranslationStatusType } : {}),
      offset: query.offset,
      limit: query.limit,
    })
  )
}
