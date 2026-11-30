import type { MedusaContainer } from "@medusajs/framework/types"
import { MathBN, Modules } from "@medusajs/framework/utils"
import type { AutomationCoupon } from "../../../lib/messaging/templates"

type Container = Pick<MedusaContainer, "resolve">

type BNInput = Parameters<typeof MathBN.convert>[0]

/** What the coupon check reads of a promotion's campaign (Medusa's `CampaignDTO`). */
export interface CampaignRow {
  starts_at?: Date | string | null
  ends_at?: Date | string | null
  budget?: { type?: string | null; limit?: BNInput | null; used?: BNInput | null } | null
}

/**
 * Whether the promotion's campaign takes a code now: begun, not ended, and
 * its budget (spend or uses) not used up. A budget counted per attribute
 * (per customer) cannot be told for the shop as a whole and is left to
 * checkout, which refuses it there. A promotion without a campaign has
 * none of these limits.
 */
export function campaignOpen(campaign: CampaignRow | null | undefined, now: Date): boolean {
  if (!campaign) {
    return true
  }
  if (campaign.starts_at && new Date(campaign.starts_at).getTime() > now.getTime()) {
    return false
  }
  if (campaign.ends_at && new Date(campaign.ends_at).getTime() <= now.getTime()) {
    return false
  }
  const budget = campaign.budget
  if (
    budget?.limit !== null &&
    budget?.limit !== undefined &&
    (budget.type === "spend" || budget.type === "usage")
  ) {
    return MathBN.lt(budget.used ?? 0, budget.limit)
  }
  return true
}

/**
 * The code of the promotion the shop picked, while it is active, has a
 * code, is not automatic and its campaign takes it now (dates, budget);
 * null otherwise (the e-mail then goes without one rather than promising
 * a dead code).
 */
export async function couponOf(
  container: Container,
  promotionId: string | null,
  now: Date = new Date()
): Promise<AutomationCoupon | null> {
  if (!promotionId) {
    return null
  }
  const [promotion] = await container.resolve(Modules.PROMOTION).listPromotions(
    { id: promotionId },
    {
      select: ["id", "code", "status", "is_automatic"],
      relations: ["campaign", "campaign.budget"],
      take: 1,
    }
  )
  const campaign = (promotion as unknown as { campaign?: CampaignRow | null } | undefined)?.campaign
  return promotion?.code &&
    promotion.status === "active" &&
    !promotion.is_automatic &&
    campaignOpen(campaign, now)
    ? { code: promotion.code }
    : null
}
