import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { requestMessageLocaleOf } from "../../../../lib/messaging/locale"
import { customerMessageViews } from "../../../../workflows/messaging/template-texts"

/**
 * GET /admin/messaging/customer-messages (adr/0036 Ek 2026-11-10): every
 * message the shop's customers get, by group, each field's platform text
 * beside the shop's own, its `{belirteç}`s and whether it goes.
 * `?locale=en` (docs/24 E3): the same in another language, the platform's
 * and the shop's words in it; none is Turkish, an unknown one is refused.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const locale = requestMessageLocaleOf(req.query["locale"])
  res.setHeader("Cache-Control", "no-store")
  res.json({ messages: await customerMessageViews(req.scope, locale) })
}
