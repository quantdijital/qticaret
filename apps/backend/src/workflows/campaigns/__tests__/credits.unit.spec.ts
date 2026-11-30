import { Modules } from "@medusajs/framework/utils"
import type { EmailCreditsStatus } from "@qticaret/types/control-plane"
import { emailCreditsStatus } from "../../../lib/control-plane/email-credits"
import { emailTransport } from "../../../lib/messaging/email"
import { shopSmtpAccount } from "../../../lib/messaging/email/shop-transport"
import { CAMPAIGNS_MODULE } from "../../../modules/campaigns"
import { MESSAGING_MODULE } from "../../../modules/messaging"
import { deliver } from "../../messaging/deliver"
import { campaignCreditFit, creditsBack, marketingCreditsEnforced } from "../credits"
import { prepareCampaign } from "../prepare"
import { quotaLeft } from "../quota"
import { sendTurn } from "../turn"

jest.mock("../../../lib/control-plane/email-credits", () => ({ emailCreditsStatus: jest.fn() }))
jest.mock("../../../lib/messaging/email", () => ({ emailTransport: jest.fn() }))
jest.mock("../../../lib/messaging/email/shop-transport", () => ({ shopSmtpAccount: jest.fn() }))
jest.mock("../../messaging/deliver", () => ({ deliver: jest.fn() }))
jest.mock("../prepare", () => ({
  prepareCampaign: jest.fn(),
  personalise: jest.fn(() => ({})),
}))
jest.mock("../quota", () => ({ quotaLeft: jest.fn() }))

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

const listBulkMessageRecipients = jest.fn()
const updateBulkMessageRecipients = jest.fn()
const listBulkMessages = jest.fn()
const listCustomers = jest.fn()
const container = {
  resolve: (key: string) =>
    key === CAMPAIGNS_MODULE
      ? { listBulkMessageRecipients, updateBulkMessageRecipients, listBulkMessages }
      : key === MESSAGING_MODULE
        ? { listMessageConsents: jest.fn(), iysAddressOf: jest.fn() }
        : key === Modules.CUSTOMER
          ? { listCustomers }
          : undefined,
}

const recipients = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    id: `rcp_${String(index)}`,
    source: "customer",
    source_id: `cus_${String(index)}`,
    customer_id: `cus_${String(index)}`,
  }))

const campaign = { id: "cmp_1", channel: "email" } as never
const turn = () =>
  sendTurn(container as never, campaign, { batch: 50, spacing: 0, now: new Date() })

beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(shopSmtpAccount).mockResolvedValue(null)
  jest.mocked(emailTransport).mockReturnValue({ name: "relay" } as never)
  jest.mocked(emailCreditsStatus).mockResolvedValue(status())
  jest.mocked(prepareCampaign).mockResolvedValue({} as never)
  jest.mocked(quotaLeft).mockResolvedValue({ limit: 1_000, left: 1_000 })
  jest.mocked(deliver).mockResolvedValue({ email: "sent" })
  listBulkMessageRecipients.mockImplementation((_filter: unknown, config: { take: number }) =>
    Promise.resolve(recipients(config.take))
  )
  updateBulkMessageRecipients.mockResolvedValue([])
  listBulkMessages.mockResolvedValue([{ status: "sending" }])
  listCustomers.mockImplementation((filter: { id: string[] }) =>
    Promise.resolve(filter.id.map((id) => ({ id, email: `${id}@ornek.example`, first_name: null })))
  )
})

describe("where marketing credits are enforced (docs/27 M2)", () => {
  it("is only where the relay sends and the shop has no mail server of its own", async () => {
    expect(await marketingCreditsEnforced(container as never)).toBe(true)
    jest.mocked(emailTransport).mockReturnValue({ name: "resend" } as never)
    expect(await marketingCreditsEnforced(container as never)).toBe(false)
    jest.mocked(emailTransport).mockReturnValue({ name: "relay" } as never)
    jest.mocked(shopSmtpAccount).mockResolvedValue({} as never)
    expect(await marketingCreditsEnforced(container as never)).toBe(false)
  })

  it("asks the control plane past the kept answer when told to", async () => {
    jest.mocked(emailCreditsStatus).mockResolvedValue(status({ plan_balance: 40 }))
    expect(await campaignCreditFit(container as never, 100, true)).toEqual({
      enforced: true,
      remaining: 40,
      short: 60,
    })
    expect(emailCreditsStatus).toHaveBeenCalledWith({ fresh: true })
  })
})

describe("a campaign turn and the credits", () => {
  it("sends no more than the credits left", async () => {
    jest.mocked(emailCreditsStatus).mockResolvedValue(status({ plan_balance: 3 }))
    expect(await turn()).toEqual({ sent: 3, stop: null })
    expect(listBulkMessageRecipients).toHaveBeenCalledWith(
      { campaign_id: "cmp_1", status: "pending" },
      expect.objectContaining({ take: 3 })
    )
    expect(deliver).toHaveBeenCalledTimes(3)
  })

  it("pauses for credits when none are left, sending nothing", async () => {
    jest.mocked(emailCreditsStatus).mockResolvedValue(status({ plan_balance: 0 }))
    expect(await turn()).toEqual({ sent: 0, stop: "credits" })
    expect(listBulkMessageRecipients).not.toHaveBeenCalled()
    expect(deliver).not.toHaveBeenCalled()
  })

  it("pauses when the relay refuses one meanwhile; the refused recipient is not sent again", async () => {
    jest.mocked(emailCreditsStatus).mockResolvedValue(status({ plan_balance: 5 }))
    jest
      .mocked(deliver)
      .mockResolvedValueOnce({ email: "sent" })
      .mockResolvedValueOnce({ email: "no_credits" })
    expect(await turn()).toEqual({ sent: 1, stop: "credits" })
    expect(deliver).toHaveBeenCalledTimes(2)
    expect(updateBulkMessageRecipients).toHaveBeenLastCalledWith({
      id: "rcp_1",
      status: "failed",
      reason: "no_credits",
    })
  })

  it("is not metered where the relay does not send", async () => {
    jest.mocked(emailTransport).mockReturnValue({ name: "resend" } as never)
    jest.mocked(emailCreditsStatus).mockResolvedValue(status({ plan_balance: 0 }))
    expect((await turn()).sent).toBe(50)
  })

  it("is not metered for texts", async () => {
    jest.mocked(emailCreditsStatus).mockResolvedValue(status({ plan_balance: 0 }))
    jest.mocked(deliver).mockResolvedValue({ sms: "sent" })
    listCustomers.mockImplementation((filter: { id: string[] }) =>
      Promise.resolve(filter.id.map((id) => ({ id, phone: "+905550000000", first_name: null })))
    )
    const sms = { id: "cmp_2", channel: "sms" } as never
    const result = await sendTurn(container as never, sms, {
      batch: 4,
      spacing: 0,
      now: new Date(),
    })
    expect(result).toEqual({ sent: 4, stop: null })
    expect(emailCreditsStatus).not.toHaveBeenCalled()
  })
})

describe("a campaign paused for credits wakes", () => {
  it("when a pack is paid or a new month's allowance comes", async () => {
    jest.mocked(emailCreditsStatus).mockResolvedValue(status({ plan_balance: 0 }))
    expect(await creditsBack(container as never)).toBe(false)
    jest
      .mocked(emailCreditsStatus)
      .mockResolvedValue(status({ plan_balance: 0, purchased_balance: 10_000 }))
    expect(await creditsBack(container as never)).toBe(true)
    // Read fresh: a paid pack is not hidden behind the kept answer
    expect(emailCreditsStatus).toHaveBeenLastCalledWith({ fresh: true })
  })

  it("when the shop no longer sends through the relay", async () => {
    jest.mocked(emailCreditsStatus).mockResolvedValue(status({ plan_balance: 0 }))
    jest.mocked(emailTransport).mockReturnValue({ name: "resend" } as never)
    expect(await creditsBack(container as never)).toBe(true)
    jest.mocked(emailCreditsStatus).mockResolvedValue(null)
    expect(await creditsBack(container as never)).toBe(true)
    jest.mocked(emailTransport).mockReturnValue({ name: "relay" } as never)
  })

  it("stays paused while the credits cannot be read, and wakes once they can", async () => {
    jest.mocked(emailTransport).mockReturnValue({ name: "relay" } as never)
    jest.mocked(emailCreditsStatus).mockResolvedValue(null)
    expect(await creditsBack(container as never)).toBe(false)
    jest.mocked(emailCreditsStatus).mockResolvedValue(status({ plan_balance: 5 }))
    expect(await creditsBack(container as never)).toBe(true)
  })
})
