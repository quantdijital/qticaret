import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { renderCampaignDraft } from "../../../../../workflows/campaigns/render-draft"
import type { AdminRenderCampaignDraftType } from "../../validators"

/**
 * POST /admin/bulk-messages/:id/render (docs/27 M3): the block editor's
 * live preview of what is typed, not yet saved. `{ subject, preheader,
 * html, text, bytes, clipped }`. Writes nothing, but it is a POST: only
 * those who write campaigns (owner, admin) reach it, within a budget per
 * person (`api/http/campaign-routes.ts`). Never cached.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminRenderCampaignDraftType>,
  res: MedusaResponse
): Promise<void> {
  const body = req.validatedBody
  const rendered = await renderCampaignDraft(req.scope, {
    id: req.params["id"] ?? "",
    user_id: req.auth_context.actor_id,
    subject: body.subject ?? null,
    preheader: body.preheader ?? null,
    body: body.body,
    locale: body.locale,
  })
  res.setHeader("Cache-Control", "no-store")
  res.json(rendered)
}
