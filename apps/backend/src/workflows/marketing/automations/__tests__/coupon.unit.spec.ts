import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { campaignOpen, couponOf } from "../coupon"
import type { CampaignRow } from "../coupon"

const NOW = new Date("2026-11-30T10:00:00Z")
const DAY = 24 * 60 * 60 * 1000
const at = (days: number) => new Date(NOW.getTime() + days * DAY)

function containerWith(promotion: Record<string, unknown> | null) {
  const listPromotions = jest.fn().mockResolvedValue(promotion ? [promotion] : [])
  const services: Record<string, unknown> = { [Modules.PROMOTION]: { listPromotions } }
  return {
    container: { resolve: (key: string) => services[key] } as unknown as MedusaContainer,
    listPromotions,
  }
}

const active = (campaign: CampaignRow | null) => ({
  id: "promo_1",
  code: "HOSGELDIN",
  status: "active",
  is_automatic: false,
  campaign,
})

describe("whether a promotion's campaign takes its code now", () => {
  it("takes it with no campaign, or within its dates and budget", () => {
    expect(campaignOpen(null, NOW)).toBe(true)
    expect(campaignOpen({ starts_at: at(-1), ends_at: at(1) }, NOW)).toBe(true)
    expect(campaignOpen({ budget: { type: "usage", limit: 100, used: 99 } }, NOW)).toBe(true)
    expect(campaignOpen({ budget: { type: "usage", limit: null, used: 500 } }, NOW)).toBe(true)
  })

  it("refuses it before it begins, once it ends, or with the budget used up", () => {
    expect(campaignOpen({ starts_at: at(1) }, NOW)).toBe(false)
    expect(campaignOpen({ ends_at: at(-1).toISOString() }, NOW)).toBe(false)
    expect(campaignOpen({ budget: { type: "usage", limit: 100, used: 100 } }, NOW)).toBe(false)
    expect(campaignOpen({ budget: { type: "spend", limit: 5000, used: 5000.5 } }, NOW)).toBe(false)
  })

  it("leaves a budget counted per customer to checkout", () => {
    expect(campaignOpen({ budget: { type: "use_by_attribute", limit: 1, used: 40 } }, NOW)).toBe(
      true
    )
  })
})

describe("the automation e-mail's coupon", () => {
  it("names the code of an active, coded, manual promotion in an open campaign", async () => {
    const { container, listPromotions } = containerWith(active({ ends_at: at(3) }))
    expect(await couponOf(container, "promo_1", NOW)).toEqual({ code: "HOSGELDIN" })
    expect(listPromotions).toHaveBeenCalledWith(
      { id: "promo_1" },
      expect.objectContaining({ relations: ["campaign", "campaign.budget"] })
    )
  })

  it("goes without one when the campaign ended or its budget is spent", async () => {
    expect(
      await couponOf(containerWith(active({ ends_at: at(-1) })).container, "promo_1", NOW)
    ).toBeNull()
    expect(
      await couponOf(
        containerWith(active({ budget: { type: "usage", limit: 10, used: 10 } })).container,
        "promo_1",
        NOW
      )
    ).toBeNull()
  })

  it("goes without one for an automatic, inactive or missing promotion", async () => {
    expect(
      await couponOf(
        containerWith({ ...active(null), is_automatic: true }).container,
        "promo_1",
        NOW
      )
    ).toBeNull()
    expect(
      await couponOf(containerWith({ ...active(null), status: "draft" }).container, "promo_1", NOW)
    ).toBeNull()
    expect(await couponOf(containerWith(null).container, "promo_1", NOW)).toBeNull()
    expect(await couponOf(containerWith(active(null)).container, null, NOW)).toBeNull()
  })
})
