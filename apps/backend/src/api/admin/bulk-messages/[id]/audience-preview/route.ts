import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { SMS_MAX_PARTS } from "../../../../../lib/campaigns/sms"
import type { CampaignSource } from "../../../../../lib/campaigns/types"
import { CAMPAIGNS_MODULE } from "../../../../../modules/campaigns"
import { resolveAudience } from "../../../../../workflows/campaigns/audience"
import { campaignCreditFit } from "../../../../../workflows/campaigns/credits"
import { quotaLeft } from "../../../../../workflows/campaigns/quota"
import { campaignOf } from "../../../../../workflows/campaigns/save"
import { longestSmsOf } from "../../../../../workflows/campaigns/sms-length"
import type { AdminPreviewCampaignAudienceType } from "../../validators"

/**
 * POST /admin/bulk-messages/:id/audience-preview (adr/0050 §3): how many the
 * campaign would reach now, and why the rest would not; with what today's
 * quota sends today and what waits for the next day; for e-mail, how it
 * fits the marketing credits left (docs/27 M2: `short` recipients past
 * them, the scheduling warning; `enforced` false when the shop does not
 * send through the relay). Counts only: no address, no name. Nothing is
 * fixed until it is sent.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPreviewCampaignAudienceType>,
  res: MedusaResponse
): Promise<void> {
  const campaign = await campaignOf(req.scope.resolve(CAMPAIGNS_MODULE), req.params["id"] ?? "")
  const channel = req.validatedBody.channel ?? campaign.channel
  const sorted = await resolveAudience(req.scope, {
    channel,
    sources: (req.validatedBody.audience ?? campaign.audience) as unknown as CampaignSource[],
    campaign_id: campaign.id,
  })
  const quota = await quotaLeft(req.scope, channel, new Date())
  const eligible = sorted.eligible.length
  const today = Math.min(eligible, quota.left)
  const credits = channel === "email" ? await campaignCreditFit(req.scope, eligible, true) : null
  // The longest text any recipient gets, across its languages (docs/27 M3)
  const longest = channel === "sms" ? await longestSmsOf(req.scope, campaign) : null
  res.setHeader("Cache-Control", "no-store")
  res.json({
    channel,
    audience: sorted.audience,
    eligible,
    excluded: sorted.excluded,
    quota: { limit: quota.limit, left: quota.left, today, later: eligible - today },
    credits,
    sms: longest ? { parts: longest.parts, max_parts: SMS_MAX_PARTS } : null,
  })
}
