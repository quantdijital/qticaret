import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { testSendCampaignWorkflow } from "../../../../../workflows/campaigns/test-send"
import type { AdminTestSendCampaignType } from "../../validators"

/**
 * POST /admin/bulk-messages/:id/test-send (adr/0050 §5): to the asking staff
 * member's own address only; no address is taken from the request. The
 * body may name the language the editor shows (docs/27 M3).
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminTestSendCampaignType>,
  res: MedusaResponse
): Promise<void> {
  const { result } = await testSendCampaignWorkflow(req.scope).run({
    input: {
      id: req.params["id"] ?? "",
      user_id: req.auth_context.actor_id,
      locale: req.validatedBody.locale,
    },
  })
  res.json({ sent: true, channel: result.channel, to: result.to })
}
