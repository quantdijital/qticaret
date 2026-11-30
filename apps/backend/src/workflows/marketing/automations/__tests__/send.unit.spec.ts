import type { MedusaContainer } from "@medusajs/framework/types"
import { MARKETING_AUTOMATIONS_MODULE } from "../../../../modules/marketing-automations"
import { MESSAGING_MODULE } from "../../../../modules/messaging"
import { deliver } from "../../../messaging/deliver"
import type { Candidate } from "../candidates"
import { loadAutomationMessage } from "../loader"
import { retryableError, sendCandidate } from "../send"

jest.mock("../../../messaging/deliver", () => ({ deliver: jest.fn() }))
jest.mock("../loader", () => ({ loadAutomationMessage: jest.fn() }))
jest.mock("../candidates", () => ({ candidatesOf: jest.fn() }))

const NOW = new Date("2026-11-30T09:00:00Z")
const DAY = 24 * 60 * 60 * 1000

interface Row {
  id: string
  automation: string
  subject_key: string
  period_key: string
  recipient_hash: string
  outcome: string
  created_at: Date
}

/** The automations module over an in-memory table, its key unique as the database's. */
function automationsTable(rows: Row[]) {
  let next = 0
  return {
    claim: jest.fn((input: Omit<Row, "id" | "outcome" | "created_at">) => {
      const taken = rows.some(
        (row) =>
          row.automation === input.automation &&
          row.subject_key === input.subject_key &&
          row.period_key === input.period_key
      )
      if (taken) {
        return Promise.resolve(null)
      }
      next += 1
      const row = { ...input, id: `autosend_${String(next)}`, outcome: "pending", created_at: NOW }
      rows.push(row)
      return Promise.resolve({ id: row.id })
    }),
    settle: jest.fn((id: string, outcome: string) => {
      const index = rows.findIndex((row) => row.id === id)
      const row = rows[index]
      if (["sent", "no_consent", "suppressed", "gone", "error"].includes(outcome) && row) {
        row.outcome = outcome
      } else {
        rows.splice(index, 1)
      }
      return Promise.resolve()
    }),
    sentToSince: jest.fn((hash: string, since: Date) =>
      Promise.resolve(
        rows.some(
          (row) =>
            row.recipient_hash === hash &&
            ["sent", "pending"].includes(row.outcome) &&
            row.created_at >= since
        )
      )
    ),
    deleteAutomationSends: jest.fn((id: string) => {
      rows.splice(
        rows.findIndex((row) => row.id === id),
        1
      )
      return Promise.resolve()
    }),
  }
}

function containerWith(rows: Row[]) {
  const automations = automationsTable(rows)
  const services: Record<string, unknown> = {
    [MARKETING_AUTOMATIONS_MODULE]: automations,
    [MESSAGING_MODULE]: {
      recipientOf: (_channel: string, address: string) =>
        address.includes("@") ? { hash: `h:${address.toLowerCase()}`, masked: "a***" } : null,
    },
  }
  return {
    container: { resolve: (key: string) => services[key] } as unknown as MedusaContainer,
    automations,
  }
}

const welcome = (overrides: Partial<Candidate> = {}): Candidate => ({
  automation: "welcome",
  subject_key: "h:ayse@example.com",
  period_key: "once",
  source_id: "mcons_1",
  customer_id: null,
  email: "ayse@example.com",
  facts: { promotion_id: null },
  ...overrides,
})

beforeEach(() => {
  jest.mocked(loadAutomationMessage).mockResolvedValue({
    vars: { customerName: "Ayşe", shopUrl: "https://magaza.example", coupon: null },
    recipients: { email: "ayse@example.com" },
    receiverId: null,
    resourceType: "automation_send",
  })
  jest.mocked(deliver).mockResolvedValue({ email: "sent" })
})
afterEach(() => {
  jest.clearAllMocks()
})

describe("an automation e-mail, once per reason", () => {
  it("sends a reason once however often the run comes", async () => {
    const rows: Row[] = []
    const { container } = containerWith(rows)
    expect(await sendCandidate(container, welcome(), NOW, new Set())).toBe("sent")
    expect(
      await sendCandidate(container, welcome(), new Date(NOW.getTime() + 2 * DAY), new Set())
    ).toBe("claimed")
    expect(deliver).toHaveBeenCalledTimes(1)
    expect(jest.mocked(deliver).mock.calls[0]?.[1]).toMatchObject({
      template: "automation.welcome",
      resource: { type: "automation_send", id: "welcome|h:ayse@example.com|once" },
    })
  })

  it("keeps one automation e-mail a recipient a day, across automations", async () => {
    const rows: Row[] = []
    const { container, automations } = containerWith(rows)
    await sendCandidate(container, welcome(), NOW, new Set())
    const winback = welcome({
      automation: "winback",
      subject_key: "cus_1",
      period_key: "order_1",
      customer_id: "cus_1",
    })
    expect(
      await sendCandidate(container, winback, new Date(NOW.getTime() + DAY / 2), new Set())
    ).toBe("capped")
    // Not claimed: a later run past the gap sends it
    expect(automations.claim).toHaveBeenCalledTimes(1)
    expect(
      await sendCandidate(container, winback, new Date(NOW.getTime() + DAY + 1), new Set())
    ).toBe("sent")
  })

  it("keeps the key used for good when there is no consent", async () => {
    jest.mocked(deliver).mockResolvedValue({ email: "no_consent" })
    const rows: Row[] = []
    const { container } = containerWith(rows)
    expect(await sendCandidate(container, welcome(), NOW, new Set())).toBe("no_consent")
    expect(rows).toHaveLength(1)
    expect(await sendCandidate(container, welcome(), NOW, new Set())).toBe("claimed")
  })

  it("gives the key back when the credits are spent, so a later run sends it", async () => {
    jest.mocked(deliver).mockResolvedValueOnce({ email: "no_credits" })
    const rows: Row[] = []
    const { container } = containerWith(rows)
    expect(await sendCandidate(container, welcome(), NOW, new Set())).toBe("no_credits")
    expect(rows).toHaveLength(0)
    expect(await sendCandidate(container, welcome(), NOW, new Set())).toBe("sent")
  })

  it("gives the key back when sending throws for a connection, and sends under the same id", async () => {
    jest
      .mocked(deliver)
      .mockRejectedValueOnce(Object.assign(new Error("db gone"), { code: "ECONNRESET" }))
    const rows: Row[] = []
    const { container } = containerWith(rows)
    await expect(sendCandidate(container, welcome(), NOW, new Set())).rejects.toThrow("db gone")
    expect(rows).toHaveLength(0)
    expect(await sendCandidate(container, welcome(), NOW, new Set())).toBe("sent")
    // A new claim, the same reason: deliver()'s once-per-resource key still holds
    const ids = jest.mocked(deliver).mock.calls.map((call) => call[1].resource.id)
    expect(ids).toEqual(["welcome|h:ayse@example.com|once", "welcome|h:ayse@example.com|once"])
    expect(rows[0]?.id).toBe("autosend_2")
  })

  it("keeps the key as an error when sending throws for another reason", async () => {
    jest.mocked(deliver).mockRejectedValueOnce(new Error("render failed"))
    const rows: Row[] = []
    const { container } = containerWith(rows)
    await expect(sendCandidate(container, welcome(), NOW, new Set())).rejects.toThrow(
      "render failed"
    )
    expect(rows.map((row) => row.outcome)).toEqual(["error"])
    expect(await sendCandidate(container, welcome(), NOW, new Set())).toBe("claimed")
    expect(deliver).toHaveBeenCalledTimes(1)
  })

  it("knows a passing failure by its code", () => {
    expect(retryableError(Object.assign(new Error("x"), { code: "08006" }))).toBe(true)
    expect(retryableError(Object.assign(new Error("x"), { code: "40P01" }))).toBe(true)
    expect(retryableError(Object.assign(new Error("x"), { code: "23505" }))).toBe(false)
    expect(retryableError(new Error("x"))).toBe(false)
    expect(retryableError(null)).toBe(false)
  })

  it("settles as gone when what it was about is gone, and sends nothing", async () => {
    jest.mocked(loadAutomationMessage).mockResolvedValue(null)
    const rows: Row[] = []
    const { container } = containerWith(rows)
    expect(await sendCandidate(container, welcome(), NOW, new Set())).toBe("gone")
    expect(deliver).not.toHaveBeenCalled()
  })

  it("sends nothing to a wholesaler or an address that is none", async () => {
    const { container, automations } = containerWith([])
    expect(
      await sendCandidate(container, welcome({ customer_id: "cus_w" }), NOW, new Set(["cus_w"]))
    ).toBe("wholesale")
    expect(
      await sendCandidate(container, welcome({ email: "not-an-address" }), NOW, new Set())
    ).toBe("invalid_recipient")
    expect(automations.claim).not.toHaveBeenCalled()
  })
})
