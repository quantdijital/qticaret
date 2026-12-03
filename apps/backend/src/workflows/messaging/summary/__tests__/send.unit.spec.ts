import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import type { SummaryFacts } from "../../../../lib/messaging/summary/content"
import { MESSAGING_MODULE } from "../../../../modules/messaging"
import { PLATFORM_SETTINGS_MODULE } from "../../../../modules/platform-settings"
import { STAFF_ROLES_MODULE } from "../../../../modules/staff-roles"
import { deliver } from "../../deliver"
import { readSummaryFacts } from "../read"
import { sendDueSummaries, sendSampleSummary, tipWanted } from "../send"

/**
 * The job's send: once per period and member (claimed before the send,
 * given back on a failure), quiet periods kept as done, a sample only to
 * the member asking.
 */

jest.mock("../read", () => ({ readSummaryFacts: jest.fn() }))
jest.mock("../../deliver", () => ({ deliver: jest.fn() }))
jest.mock("../../../../lib/messaging/summary/token", () => ({
  ...jest.requireActual<object>("../../../../lib/messaging/summary/token"),
  summaryOffUrl: (userId: string) => `https://api.example/summary-email/off?t=${userId}.mac`,
}))
jest.mock("../../../../lib/env", () => ({
  ...jest.requireActual<object>("../../../../lib/env"),
  panelUrl: () => "https://panel.example",
}))

const readMock = readSummaryFacts as jest.MockedFunction<typeof readSummaryFacts>
const deliverMock = deliver as jest.MockedFunction<typeof deliver>

const OWNER = "user_01JABCDEFGHJKMNPQRSTVWXYZ0"
const OPS = "user_01JZYXWVTSRQPNMKJHGFEDCBA9"
const STRANGER = "user_01JQQQQQQQQQQQQQQQQQQQQQQQ"

// Monday 08:30 in Turkey
const MONDAY = new Date("2026-12-07T05:30:00Z")

const busyFacts: SummaryFacts = {
  sales: {
    orders: 3,
    previous_orders: 1,
    revenue: 900,
    previous_revenue: 300,
    average: 300,
    previous_average: 300,
    top: [],
    days: [],
    other_currency_orders: 0,
  },
  new_customers: 1,
  counts: { out_of_stock: 1 },
  marketplace: [],
  insights: [],
  late_before: "2026-12-03",
  incomplete: false,
}

const quietFacts: SummaryFacts = {
  ...busyFacts,
  sales: busyFacts.sales && { ...busyFacts.sales, orders: 0 },
  counts: {},
}

// The waiting counts could not be read: the mail would wrongly say nothing waits
const unreadFacts: SummaryFacts = { ...quietFacts, sales: null, incomplete: true }

function containerWith(settings: Record<string, unknown>) {
  // The last period sent, per member and kind, as the table keeps it
  const last = new Map<string, string>()
  const messaging = {
    summaryPrefsOf: jest.fn(() =>
      Promise.resolve(new Map([[OPS, { subscribed: true, locale: "en" }]]))
    ),
    claimSummaryPeriod: jest.fn((user: string, kind: string, period: string) => {
      const previous = last.get(`${user}:${kind}`) ?? null
      if (previous !== null && previous >= period) {
        return Promise.resolve(undefined)
      }
      last.set(`${user}:${kind}`, period)
      return Promise.resolve({ previous })
    }),
    releaseSummaryPeriod: jest.fn(
      (user: string, kind: string, period: string, previous: string | null) => {
        if (last.get(`${user}:${kind}`) === period) {
          if (previous === null) {
            last.delete(`${user}:${kind}`)
          } else {
            last.set(`${user}:${kind}`, previous)
          }
        }
        return Promise.resolve()
      }
    ),
  }
  const users = [
    { id: OWNER, email: "owner@shop.example" },
    { id: OPS, email: "ops@shop.example" },
    // No role: never a recipient
    { id: STRANGER, email: "stranger@shop.example" },
  ]
  const services: Record<string, unknown> = {
    [PLATFORM_SETTINGS_MODULE]: {
      getSection: jest.fn(() =>
        Promise.resolve({
          summary_mode: "both",
          summary_hour: 8,
          summary_weekday: 1,
          summary_skip_empty: true,
          ...settings,
        })
      ),
    },
    [Modules.USER]: {
      listUsers: jest.fn((filter: { id?: string }) =>
        Promise.resolve(filter.id ? users.filter((user) => user.id === filter.id) : users)
      ),
    },
    [STAFF_ROLES_MODULE]: {
      rolesOf: jest.fn((ids: string[]) =>
        Promise.resolve(
          new Map(
            ids.flatMap((id) =>
              id === OWNER ? [[id, "owner"]] : id === OPS ? [[id, "operations"]] : []
            )
          )
        )
      ),
    },
    [MESSAGING_MODULE]: messaging,
  }
  const container = {
    resolve: (key: string) => services[key],
  } as unknown as MedusaContainer
  return { container, messaging, last }
}

const sentTo = () =>
  deliverMock.mock.calls.map(([, input]) => `${input.recipients.email ?? ""} ${input.resource.id}`)

beforeEach(() => {
  readMock.mockReset().mockResolvedValue(busyFacts)
  deliverMock.mockReset().mockResolvedValue({ email: "sent" })
})

describe("sendDueSummaries", () => {
  it("sends each due period once to each recipient, in their language", async () => {
    const { container } = containerWith({})
    const tally = await sendDueSummaries(container, MONDAY)
    expect(tally).toEqual({ sent: 4, quiet: 0, failed: 0 })
    expect(sentTo()).toEqual([
      `owner@shop.example daily:2026-12-06:${OWNER}`,
      `ops@shop.example daily:2026-12-06:${OPS}`,
      `owner@shop.example weekly:2026-11-30:${OWNER}`,
      `ops@shop.example weekly:2026-11-30:${OPS}`,
    ])
    expect(deliverMock.mock.calls.map(([, input]) => input.locale)).toEqual([
      "tr",
      "en",
      "tr",
      "en",
    ])
    // The shop's numbers read once per period, not per recipient
    expect(readMock).toHaveBeenCalledTimes(2)
  })

  it("sends nothing a second time: a restart or a second run finds the period taken", async () => {
    const { container } = containerWith({})
    await sendDueSummaries(container, MONDAY)
    deliverMock.mockClear()
    const again = await sendDueSummaries(container, new Date("2026-12-07T07:05:00Z"))
    expect(again).toEqual({ sent: 0, quiet: 0, failed: 0 })
    expect(deliverMock).not.toHaveBeenCalled()
  })

  it("gives a failed send back, so the next run within the late window tries again", async () => {
    const { container, messaging } = containerWith({ summary_mode: "daily" })
    deliverMock.mockResolvedValueOnce({ email: "failed" }).mockRejectedValueOnce(new Error("down"))
    expect(await sendDueSummaries(container, MONDAY)).toEqual({ sent: 0, quiet: 0, failed: 2 })
    expect(messaging.releaseSummaryPeriod).toHaveBeenCalledTimes(2)
    deliverMock.mockClear()
    expect(await sendDueSummaries(container, new Date("2026-12-07T06:05:00Z"))).toEqual({
      sent: 2,
      quiet: 0,
      failed: 0,
    })
  })

  it("keeps a period whose send another path already made (duplicate) as done", async () => {
    const { container, messaging } = containerWith({ summary_mode: "daily" })
    deliverMock.mockResolvedValue({ email: "duplicate" })
    await sendDueSummaries(container, MONDAY)
    expect(messaging.releaseSummaryPeriod).not.toHaveBeenCalled()
  })

  it("skips a quiet period without sending, and counts it as done", async () => {
    const { container, messaging } = containerWith({ summary_mode: "daily" })
    readMock.mockResolvedValue(quietFacts)
    expect(await sendDueSummaries(container, MONDAY)).toEqual({ sent: 0, quiet: 2, failed: 0 })
    expect(deliverMock).not.toHaveBeenCalled()
    expect(messaging.releaseSummaryPeriod).not.toHaveBeenCalled()
  })

  it("sends nothing while a needed part cannot be read, and tries again in the late window", async () => {
    const { container, messaging } = containerWith({ summary_mode: "daily" })
    readMock.mockResolvedValue(unreadFacts)
    expect(await sendDueSummaries(container, MONDAY)).toEqual({ sent: 0, quiet: 0, failed: 2 })
    expect(deliverMock).not.toHaveBeenCalled()
    expect(messaging.releaseSummaryPeriod).toHaveBeenCalledTimes(2)
    // Read once for the period, not once per member
    expect(readMock).toHaveBeenCalledTimes(1)

    readMock.mockResolvedValue(busyFacts)
    expect((await sendDueSummaries(container, new Date("2026-12-07T07:05:00Z"))).sent).toBe(2)
  })

  it("sends nothing at all when the numbers stay unread to the end of the window", async () => {
    const { container } = containerWith({ summary_mode: "daily" })
    readMock.mockResolvedValue(unreadFacts)
    await sendDueSummaries(container, MONDAY)
    await sendDueSummaries(container, new Date("2026-12-07T08:55:00Z"))
    readMock.mockResolvedValue(busyFacts)
    // 12:00 in Turkey: past the window, the period is let go
    expect(await sendDueSummaries(container, new Date("2026-12-07T09:05:00Z"))).toEqual({
      sent: 0,
      quiet: 0,
      failed: 0,
    })
    expect(deliverMock).not.toHaveBeenCalled()
  })

  it("sends a quiet period when the shop wants it anyway", async () => {
    const { container } = containerWith({ summary_mode: "daily", summary_skip_empty: false })
    readMock.mockResolvedValue(quietFacts)
    expect((await sendDueSummaries(container, MONDAY)).sent).toBe(2)
  })

  it("does nothing outside the hour and its late window, or while off", async () => {
    expect(
      await sendDueSummaries(containerWith({}).container, new Date("2026-12-07T09:00:00Z"))
    ).toEqual({ sent: 0, quiet: 0, failed: 0 })
    expect(
      await sendDueSummaries(containerWith({ summary_mode: "off" }).container, MONDAY)
    ).toEqual({ sent: 0, quiet: 0, failed: 0 })
    expect(readMock).not.toHaveBeenCalled()
  })
})

describe("sendSampleSummary", () => {
  it("goes only to the member asking, claims nothing, a fresh key each time", async () => {
    const { container, messaging } = containerWith({ summary_mode: "off" })
    expect(await sendSampleSummary(container, OWNER, "weekly", MONDAY)).toBe("sent")
    expect(deliverMock).toHaveBeenCalledTimes(1)
    const [, input] = deliverMock.mock.calls[0] ?? []
    expect(input?.recipients).toEqual({ email: "owner@shop.example" })
    expect(input?.resource.id).toMatch(/^sample:weekly:2026-11-30:user_[0-9A-Z]{26}:\d+$/)
    expect((input?.vars as { sample: boolean }).sample).toBe(true)
    expect(messaging.claimSummaryPeriod).not.toHaveBeenCalled()
  })

  it("is refused for a user who is not on the team", async () => {
    const { container } = containerWith({})
    expect(await sendSampleSummary(container, STRANGER, "daily", MONDAY)).toBe("not_staff")
    expect(deliverMock).not.toHaveBeenCalled()
  })
})

describe("tipWanted", () => {
  it("carries the tip weekly, or on the weekly day for a daily-only shop", () => {
    const settings = { summary_mode: "daily", summary_weekday: 1 } as never
    expect(tipWanted("weekly", settings, MONDAY)).toBe(true)
    expect(tipWanted("daily", settings, MONDAY)).toBe(true)
    expect(tipWanted("daily", settings, new Date("2026-12-08T05:30:00Z"))).toBe(false)
    expect(tipWanted("daily", { summary_mode: "both", summary_weekday: 1 } as never, MONDAY)).toBe(
      false
    )
  })
})
