/** What one code takes off a cart: Medusa counts it once, its amount on a spend budget. */
export interface CodeUse {
  code: string
  promotion_id: string
  amount: number
}

/** A promotion as the promotion module lists it with `campaign.budget`. */
export interface LimitedPromotion {
  id: string
  code?: string | null
  is_automatic?: boolean | null
  limit?: number | null
  used?: number | null
  campaign_id?: string | null
  campaign?: {
    id: string
    budget?: {
      type?: string | null
      limit?: unknown
      used?: unknown
    } | null
  } | null
}

export const PROMOTION_LIMIT_KEY = "promotion-usage:promotion:"
export const CAMPAIGN_BUDGET_KEY = "promotion-usage:campaign:"

const numberOf = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") {
    return null
  }
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

// The budgets counted here; a per-buyer one (`use_by_attribute`, `spend_by_attribute`) is
// counted by Medusa only, and is not one lock for the whole campaign (security review M2)
const COUNTED_BUDGETS = new Set(["usage", "spend"])

const budgetLimitOf = (promotion: LimitedPromotion): number | null => {
  const budget = promotion.campaign?.budget
  return budget && COUNTED_BUDGETS.has(budget.type ?? "") ? numberOf(budget.limit) : null
}

/**
 * The lock keys of the limits these promotions count against, sorted (two
 * checkouts take them in one order): a code with a number of uses, a
 * campaign with a usage or spend budget that has a limit. An automatic
 * promotion takes none: the shop's offers carry no limit (`offerOf`), and
 * one would put every checkout in single file (security review M2).
 */
export function usageKeys(
  promotions: readonly LimitedPromotion[],
  options: { evenUnlimited?: boolean } = {}
): string[] {
  const keys = new Set<string>()
  // To let go, every key the codes could have held: a limit taken off since is no lock kept
  const every = options.evenUnlimited === true
  for (const promotion of promotions) {
    if (promotion.is_automatic === true && !every) {
      continue
    }
    if (every || typeof promotion.limit === "number") {
      keys.add(`${PROMOTION_LIMIT_KEY}${promotion.id}`)
    }
    if (promotion.campaign && (every || budgetLimitOf(promotion) !== null)) {
      keys.add(`${CAMPAIGN_BUDGET_KEY}${promotion.campaign.id}`)
    }
  }
  return [...keys].sort()
}

/**
 * Why the order would go past a limit, as Medusa's `registerUsage`
 * (2.22.7) counts it: a promotion's uses one each; a campaign's `usage`
 * budget one per code; its `spend` budget what the codes take off. A
 * per-buyer budget (`use_by_attribute`, `spend_by_attribute`) is held by
 * the lock but counted by Medusa only. Null when every use fits.
 */
export function usageRefusal(
  promotions: readonly LimitedPromotion[],
  uses: readonly CodeUse[]
): string | null {
  const amountOf = new Map(uses.map((use) => [use.promotion_id, use.amount]))
  const campaigns = new Map<
    string,
    { budget: NonNullable<LimitedPromotion["campaign"]>["budget"]; codes: number; amount: number }
  >()
  for (const promotion of promotions) {
    if (!amountOf.has(promotion.id) || promotion.is_automatic === true) {
      continue
    }
    if (typeof promotion.limit === "number" && (promotion.used ?? 0) + 1 > promotion.limit) {
      return "promotions.limit_reached"
    }
    const campaign = promotion.campaign
    if (campaign?.budget && budgetLimitOf(promotion) !== null) {
      const entry = campaigns.get(campaign.id) ?? { budget: campaign.budget, codes: 0, amount: 0 }
      entry.codes += 1
      entry.amount += amountOf.get(promotion.id) ?? 0
      campaigns.set(campaign.id, entry)
    }
  }
  for (const { budget, codes, amount } of campaigns.values()) {
    const limit = numberOf(budget?.limit)
    const used = numberOf(budget?.used) ?? 0
    if (limit === null) {
      continue
    }
    const adding = budget?.type === "usage" ? codes : budget?.type === "spend" ? amount : 0
    // A hair over from adding decimals is not over: Medusa adds them exactly (MathBN)
    if (adding > 0 && used + adding > limit + 1e-9) {
      return "promotions.limit_reached"
    }
  }
  return null
}
