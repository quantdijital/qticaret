import type { EmailCreditsStatus } from "@qticaret/types/control-plane"
import { creditFit, creditLevel, pastFairUse, sendableNow } from "../email-credits"

const creditStatus = (overrides: Partial<EmailCreditsStatus> = {}): EmailCreditsStatus => ({
  plan_balance: 1_000,
  plan_allowance: 1_000,
  plan_period: "2026-11",
  purchased_balance: 0,
  used_this_month: 0,
  transactional_this_month: 0,
  transactional_fair_use: 10_000,
  packs: [],
  pending_order: null,
  ...overrides,
})

describe("how an audience fits the marketing credits (docs/27 M2)", () => {
  it("counts the month's allowance and bought credits together", () => {
    const status = creditStatus({ plan_balance: 300, purchased_balance: 200 })
    expect(creditFit(400, status, true)).toEqual({ enforced: true, remaining: 500, short: 0 })
    expect(creditFit(500, status, true)).toEqual({ enforced: true, remaining: 500, short: 0 })
  })

  it("names the recipients past the credits left: the scheduling warning", () => {
    const status = creditStatus({ plan_balance: 300, purchased_balance: 200 })
    expect(creditFit(1_200, status, true)?.short).toBe(700)
    // Not enforced (Resend or the shop's SMTP): the same numbers, said as information only
    expect(creditFit(1_200, status, false)).toEqual({ enforced: false, remaining: 500, short: 700 })
  })

  it("gives no warning when the credits cannot be read", () => {
    expect(creditFit(1_200, null, true)).toBeNull()
  })
})

describe("how many of a turn go now", () => {
  it("is the credits left where the relay meters, the whole batch elsewhere", () => {
    const status = creditStatus({ plan_balance: 3, purchased_balance: 0 })
    expect(sendableNow(50, creditFit(0, status, true))).toBe(3)
    expect(sendableNow(2, creditFit(0, status, true))).toBe(2)
    expect(sendableNow(50, creditFit(0, status, false))).toBe(50)
    expect(sendableNow(50, null)).toBe(50)
  })

  it("is none once they are spent: the campaign pauses for credits", () => {
    const spent = creditStatus({ plan_balance: 0, used_this_month: 1_000 })
    expect(sendableNow(50, creditFit(0, spent, true))).toBe(0)
    // A pack paid: it goes on
    const topped = creditStatus({ plan_balance: 0, purchased_balance: 10_000 })
    expect(sendableNow(50, creditFit(0, topped, true))).toBe(50)
  })
})

describe("the level the month's use reached (the staff's bell)", () => {
  it("says nothing below 80% of the allowance", () => {
    expect(creditLevel(creditStatus({ plan_balance: 1_000 }))).toBeNull()
    expect(creditLevel(creditStatus({ plan_balance: 201, used_this_month: 799 }))).toBeNull()
  })

  it("warns from 80% used", () => {
    expect(creditLevel(creditStatus({ plan_balance: 200, used_this_month: 800 }))).toBe("warn")
    expect(creditLevel(creditStatus({ plan_balance: 1, used_this_month: 999 }))).toBe("warn")
  })

  it("does not warn while bought credits cover the rest of the month", () => {
    const covered = creditStatus({
      plan_balance: 100,
      purchased_balance: 5_000,
      used_this_month: 900,
    })
    expect(creditLevel(covered)).toBeNull()
  })

  it("is exhausted when nothing is left", () => {
    expect(creditLevel(creditStatus({ plan_balance: 0, used_this_month: 1_000 }))).toBe("exhausted")
    // Bought credits used up by a shop without an allowance
    const bought = creditStatus({ plan_allowance: 0, plan_balance: 0, used_this_month: 40 })
    expect(creditLevel(bought)).toBe("exhausted")
  })

  it("says nothing to a shop that has no allowance and sent nothing", () => {
    expect(creditLevel(creditStatus({ plan_allowance: 0, plan_balance: 0 }))).toBeNull()
  })
})

describe("the transactional fair-use line", () => {
  it("is passed only above the line, and never stops a send", () => {
    expect(pastFairUse(creditStatus({ transactional_this_month: 10_000 }))).toBe(false)
    expect(pastFairUse(creditStatus({ transactional_this_month: 10_001 }))).toBe(true)
  })
})
