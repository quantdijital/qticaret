import { CAMPAIGN_BUDGET_KEY, PROMOTION_LIMIT_KEY, usageKeys, usageRefusal } from "../usage-limits"
import type { LimitedPromotion } from "../usage-limits"

const promo = (extra: Partial<LimitedPromotion> = {}): LimitedPromotion => ({
  id: "promo_1",
  code: "TEK",
  limit: null,
  used: 0,
  campaign: null,
  ...extra,
})

const budget = (type: string, limit: unknown, used: unknown) => ({
  campaign: { id: "camp_1", budget: { type, limit, used } },
})

describe("usageKeys", () => {
  it("locks a limited promotion and a campaign with a budget's limit, sorted", () => {
    expect(
      usageKeys([
        promo({ id: "promo_b", limit: 1 }),
        promo({ id: "promo_a", ...budget("usage", 10, 0) }),
        promo({ id: "promo_c" }),
      ])
    ).toEqual([`${CAMPAIGN_BUDGET_KEY}camp_1`, `${PROMOTION_LIMIT_KEY}promo_b`])
  })

  it("takes no campaign-wide lock for a per-buyer budget, none for an automatic promotion", () => {
    expect(usageKeys([promo(budget("use_by_attribute", 1, 0))])).toEqual([])
    expect(usageKeys([promo(budget("spend_by_attribute", 100, 0))])).toEqual([])
    expect(usageKeys([promo({ is_automatic: true, limit: 1 })])).toEqual([])
    expect(
      usageRefusal(
        [promo({ is_automatic: true, limit: 1, used: 1 })],
        [{ code: "TEK", promotion_id: "promo_1", amount: 10 }]
      )
    ).toBeNull()
  })

  it("locks nothing for codes without a limit", () => {
    expect(usageKeys([promo(), promo({ ...budget("usage", null, 0) })])).toEqual([])
  })

  it("lets go of every key the codes could hold", () => {
    expect(usageKeys([promo()], { evenUnlimited: true })).toEqual([`${PROMOTION_LIMIT_KEY}promo_1`])
  })
})

describe("usageRefusal (Medusa 2.22.7 registerUsage's count)", () => {
  const uses = [{ code: "TEK", promotion_id: "promo_1", amount: 10 }]

  it("refuses a code whose uses are all taken, takes its last one", () => {
    expect(usageRefusal([promo({ limit: 1, used: 1 })], uses)).toBe("promotions.limit_reached")
    expect(usageRefusal([promo({ limit: 1, used: 0 })], uses)).toBeNull()
    expect(usageRefusal([promo({ limit: 0, used: 0 })], uses)).toBe("promotions.limit_reached")
  })

  it("counts a usage budget one a code, a spend budget what it takes off", () => {
    expect(usageRefusal([promo(budget("usage", 3, 3))], uses)).toBe("promotions.limit_reached")
    expect(usageRefusal([promo(budget("usage", 3, 2))], uses)).toBeNull()
    expect(usageRefusal([promo(budget("spend", 100, 95))], uses)).toBe("promotions.limit_reached")
    expect(usageRefusal([promo(budget("spend", 100, 90))], uses)).toBeNull()
    // Decimals added up are not over the line
    expect(
      usageRefusal(
        [promo(budget("spend", 0.3, 0.1))],
        [{ code: "TEK", promotion_id: "promo_1", amount: 0.2 }]
      )
    ).toBeNull()
  })

  it("adds two codes of one campaign together", () => {
    const two = [
      promo({ id: "p1", code: "A", ...budget("usage", 2, 1) }),
      promo({ id: "p2", code: "B", ...budget("usage", 2, 1) }),
    ]
    expect(
      usageRefusal(two, [
        { code: "A", promotion_id: "p1", amount: 5 },
        { code: "B", promotion_id: "p2", amount: 5 },
      ])
    ).toBe("promotions.limit_reached")
    expect(usageRefusal(two, [{ code: "A", promotion_id: "p1", amount: 5 }])).toBeNull()
  })

  it("leaves a per-buyer budget and a code the cart does not use to Medusa", () => {
    expect(usageRefusal([promo(budget("use_by_attribute", 1, 1))], uses)).toBeNull()
    expect(usageRefusal([promo({ id: "promo_2", limit: 1, used: 1 })], uses)).toBeNull()
  })
})
