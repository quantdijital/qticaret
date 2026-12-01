import { emailCreditsStatusOf } from "../credits"
import { warnFairUse } from "../fair-use"

// The month a shop sees is Istanbul's (docs/27 M2): its transactional count
// starts at 00:00 UTC+3 on the 1st, though the relay's rows carry a UTC day.
// Pinned to the three hours where the two disagree (review of 2026-11-30).
const DECEMBER = new Date("2026-11-30T21:00:00Z")

function containerWith(planPeriod: string) {
  const module = {
    emailPlanPeriodOf: jest.fn().mockResolvedValue(planPeriod),
    emailWallet: jest.fn().mockResolvedValue({
      plan_balance: 5,
      plan_allowance: 5,
      plan_period: planPeriod,
      purchased_balance: 0,
      used_this_month: 0,
    }),
    pendingOrderOf: jest.fn().mockResolvedValue(null),
    countStreamFrom: jest.fn().mockResolvedValue(2),
    shopsPastStreamSince: jest.fn().mockResolvedValue([]),
    // No pack saved: the e-mail packs' default (platform-settings.ts)
    platformSettings: jest.fn().mockResolvedValue({
      daily_cap: 100,
      purchased_lifetime_months: 12,
      packs: [],
      routing: null,
      email_packs: null,
      updated_at: null,
      updated_by: null,
    }),
  }
  return { container: { resolve: () => module }, module }
}

describe("the e-mail month at its turn (docs/27 M2)", () => {
  for (const [label, now] of [
    ["21:30 UTC on the last day", new Date("2026-11-30T21:30:00Z")],
    ["00:30 in Istanbul on the 1st", new Date("2026-12-01T00:30:00+03:00")],
  ] as const) {
    it(`counts the shop's transactional mail from the Istanbul month's start at ${label}`, async () => {
      const { container, module } = containerWith("2026-12")
      const status = await emailCreditsStatusOf(container as never, "ten_a", now)
      expect(module.countStreamFrom).toHaveBeenCalledWith("ten_a", "transactional", DECEMBER)
      expect(status.transactional_this_month).toBe(2)

      await warnFairUse(container as never, now, () => undefined)
      expect(module.shopsPastStreamSince).toHaveBeenCalledWith(
        expect.objectContaining({ stream: "transactional", since: DECEMBER })
      )
    })
  }
})
