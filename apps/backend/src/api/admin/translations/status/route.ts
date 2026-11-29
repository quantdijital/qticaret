import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { translationLocaleOf } from "../../../../lib/translations"
import { translationStatuses } from "../../../../workflows/translations/status/measure"
import type { TranslationStatusType } from "../../../../workflows/translations/status/entities"
import type { AdminGetTranslationStatusType } from "./validators"

/**
 * How far these records are translated into a language (docs/24 §3 C6):
 * per record its required fields (the slug one of them), what is missing
 * and whether its page exists there. The panel's badge on an edit screen
 * and on a list reads it; unknown records are left out.
 */
export async function GET(
  req: AuthenticatedMedusaRequest<unknown, AdminGetTranslationStatusType>,
  res: MedusaResponse
): Promise<void> {
  const query = req.validatedQuery as AdminGetTranslationStatusType
  const locale = translationLocaleOf(query.locale)
  const statuses = await translationStatuses(
    req.scope,
    query.entity_type as TranslationStatusType,
    query.ids,
    locale
  )
  res.json({ locale, entity_type: query.entity_type, statuses })
}
