import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { tokensFor } from "../../../../../../../lib/legal"
import { translationLocaleOf } from "../../../../../../../lib/translations/locales"
import { translationStarterFor } from "../../../../../../../workflows/legal/save-translation"
import { kindOf } from "../../../../kind"

/**
 * GET /admin/legal-documents/:kind/translations/:locale/starter (docs/24
 * E1): the kind's DRAFT starter in that language, marked for a lawyer to
 * check, and the tokens it may use; 404 when the platform has none.
 */
export function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): void {
  const kind = kindOf(req)
  const locale = translationLocaleOf((req.params as Record<string, string | undefined>)["locale"])
  res.json({ starter: translationStarterFor(kind, locale), tokens: tokensFor(kind) })
}
