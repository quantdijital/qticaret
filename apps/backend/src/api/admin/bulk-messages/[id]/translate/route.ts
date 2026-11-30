import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { translateCampaignWorkflow } from "../../../../../workflows/campaigns/translate"
import type { AdminTranslateCampaignType } from "../../validators"

/**
 * POST /admin/bulk-messages/:id/translate (docs/27 M3): "Yapay zekâyla
 * çevir" in the e-mail's language tab. `{ status, translation, problems }`:
 * the e-mail in the language for the editor to show; nothing is stored, a
 * person saves it (K14). The AI task's roles and quota are checked in the
 * workflow; only those who write campaigns (owner, admin) reach it, within
 * a budget per person (`api/http/campaign-routes.ts`).
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminTranslateCampaignType>,
  res: MedusaResponse
): Promise<void> {
  const body = req.validatedBody
  const { result } = await translateCampaignWorkflow(req.scope).run({
    input: {
      id: req.params["id"] ?? "",
      locale: body.locale,
      user_id: req.auth_context.actor_id,
      subject: body.subject,
      preheader: body.preheader,
      body: body.body,
    },
  })
  res.setHeader("Cache-Control", "no-store")
  res.json(result)
}
