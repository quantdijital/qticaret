import { Modules } from "@medusajs/framework/utils"
import type { EmailCreditsStatus } from "@qticaret/types/control-plane"
import { checkEmailCredits } from "../email-credits"

const createNotifications = jest.fn()
const container = {
  resolve: (key: string) => (key === Modules.NOTIFICATION ? { createNotifications } : undefined),
}

const status = (overrides: Partial<EmailCreditsStatus> = {}): EmailCreditsStatus => ({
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

const check = (value: EmailCreditsStatus | null) =>
  checkEmailCredits(container as never, () => Promise.resolve(value))

interface Sent {
  trigger_type: string
  idempotency_key: string
  data: Record<string, unknown>
}
const sent = (): Sent[] => createNotifications.mock.calls.map(([input]) => input as Sent)

beforeEach(() => {
  jest.clearAllMocks()
  createNotifications.mockResolvedValue([])
})

describe("the marketing e-mail credits bell (docs/27 M2)", () => {
  it("says nothing when the control plane cannot say", async () => {
    expect(await check(null)).toEqual([])
    expect(createNotifications).not.toHaveBeenCalled()
  })

  it("says nothing below 80% and inside fair use", async () => {
    expect(await check(status({ plan_balance: 500, used_this_month: 500 }))).toEqual([])
    expect(createNotifications).not.toHaveBeenCalled()
  })

  it("warns at 80% once a month, the numbers in its words", async () => {
    expect(await check(status({ plan_balance: 150, used_this_month: 850 }))).toEqual([
      "email_credits_warn",
    ])
    const [alert] = sent()
    expect(alert?.trigger_type).toBe("messaging.email_credits_warn")
    // The month in its key: the next run of the month adds no second alert
    expect(alert?.idempotency_key).toBe("messaging.email_credits_warn:2026-11")
    expect(alert?.data).toMatchObject({ used: 850, allowance: 1_000, remaining: 150 })
    expect(JSON.stringify(alert?.data)).toContain("850/1000")
  })

  it("tells when they are gone", async () => {
    expect(await check(status({ plan_balance: 0, used_this_month: 1_000 }))).toEqual([
      "email_credits_exhausted",
    ])
    expect(sent()[0]?.idempotency_key).toBe("messaging.email_credits_exhausted:2026-11")
  })

  it("warns past the transactional fair-use line, beside a credits alert", async () => {
    const both = status({
      plan_balance: 0,
      used_this_month: 1_000,
      transactional_this_month: 12_000,
    })
    expect(await check(both)).toEqual(["email_credits_exhausted", "email_fair_use"])
    expect(sent()[1]?.data).toMatchObject({ count: 12_000, limit: 10_000 })
    expect(sent()[1]?.idempotency_key).toBe("messaging.email_fair_use:2026-11")
  })
})
