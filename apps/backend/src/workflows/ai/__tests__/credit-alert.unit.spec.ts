import { Modules } from "@medusajs/framework/utils"
import type { AiCreditsStatus } from "@qticaret/types/control-plane"
import { AI_MODULE } from "../../../modules/ai"
import { PLATFORM_SETTINGS_MODULE } from "../../../modules/platform-settings"
import { STAFF_ROLES_MODULE } from "../../../modules/staff-roles"
import { checkAiCredits, creditAlertViewOf } from "../credit-alert"

const mails: { resource_id: string; key: string; extra: Record<string, string> }[] = []
let mailFails = false

jest.mock("../../messaging/send-message", () => ({
  sendMessageWorkflow: () => ({
    run: ({
      input,
    }: {
      input: { resource_id: string; key: string; extra: Record<string, string> }
    }) => {
      if (mailFails) {
        return Promise.reject(new Error("smtp down"))
      }
      mails.push(input)
      return Promise.resolve({ result: { sent: true } })
    },
  }),
}))

const RANK = { ok: 0, low: 1, empty: 2 } as const
type Level = keyof typeof RANK

/**
 * The `ai_credit_alert` table as its two statements treat it: raise if
 * higher; lower only on more credits than the fewest seen.
 */
function fakeAlerts() {
  const rows = new Map<string, { level: Level; left: number; crossings: number }>()
  return {
    rows,
    raiseCreditAlert: jest.fn((period: string, level: "low" | "empty", left: number) => {
      const row = rows.get(period)
      if (row === undefined) {
        rows.set(period, { level, left, crossings: 1 })
        return Promise.resolve(1)
      }
      if (RANK[row.level] >= RANK[level]) {
        return Promise.resolve(null)
      }
      row.level = level
      row.left = left
      row.crossings += 1
      return Promise.resolve(row.crossings)
    }),
    settleCreditAlert: jest.fn((period: string, level: Level, left: number) => {
      const row = rows.get(period)
      if (row !== undefined) {
        if (RANK[row.level] > RANK[level] && left > row.left) {
          row.level = level
          row.left = left
        } else {
          row.left = Math.min(row.left, left)
        }
      }
      return Promise.resolve()
    }),
  }
}

function shop(settings: { low_alert: boolean; low_threshold: number | null }) {
  const ai = fakeAlerts()
  const notifications: { trigger_type: string; idempotency_key: string; data: unknown }[] = []
  const bell = { fails: false }
  const container = {
    resolve: (key: string): unknown => {
      switch (key) {
        case PLATFORM_SETTINGS_MODULE:
          return { getSection: () => Promise.resolve(settings) }
        case AI_MODULE:
          return ai
        case Modules.NOTIFICATION:
          return {
            createNotifications: (input: (typeof notifications)[number]) => {
              if (bell.fails) {
                return Promise.reject(new Error("bell down"))
              }
              notifications.push(input)
              return Promise.resolve([])
            },
          }
        case STAFF_ROLES_MODULE:
          return {
            listStaffRoles: () => Promise.resolve([{ user_id: "user_a" }, { user_id: "user_b" }]),
          }
        default:
          throw new Error(`unexpected ${key}`)
      }
    },
  }
  return { container, ai, notifications, bell, settings }
}

const wallet = (plan: number, purchased = 0, granted = 1000) => ({
  plan: { remaining: plan, renews_on: "2026-12-01", granted },
  purchased: { remaining: purchased, expires_on: null },
})

const status = (plan: number, purchased = 0): (() => Promise<AiCreditsStatus>) => {
  return () =>
    Promise.resolve({
      available: true,
      balance: wallet(plan, purchased),
      daily: { cap: 300, remaining: 280 },
      services: { text: "deepseek" },
      table: {},
      packs: [],
      pending_order: null,
    } as unknown as AiCreditsStatus)
}

const ON = { low_alert: true, low_threshold: null }

beforeEach(() => {
  mails.length = 0
  mailFails = false
})

describe("creditAlertViewOf: the level and its line", () => {
  it("holds 1000 granted to 200, 100 granted to 50, and the owner's own number when set", () => {
    expect(creditAlertViewOf(wallet(199), ON)).toEqual({ level: "low", threshold: 200 })
    expect(creditAlertViewOf(wallet(200), ON)).toEqual({ level: "ok", threshold: 200 })
    expect(creditAlertViewOf(wallet(49, 0, 100), ON)).toEqual({ level: "low", threshold: 50 })
    expect(creditAlertViewOf(wallet(0), ON)).toEqual({ level: "empty", threshold: 200 })
    expect(creditAlertViewOf(wallet(299), { low_alert: true, low_threshold: 300 })).toEqual({
      level: "low",
      threshold: 300,
    })
  })

  it("is null while the owner turned it off", () => {
    expect(creditAlertViewOf(wallet(0), { low_alert: false, low_threshold: null })).toBeNull()
  })
})

describe("checkAiCredits: once per crossing per period", () => {
  it("says nothing while off, or on a shop without the platform's credits", async () => {
    const off = shop({ low_alert: false, low_threshold: null })
    expect(await checkAiCredits(off.container, status(10))).toBeNull()
    const unmanaged = shop(ON)
    const none = () => Promise.resolve({ available: false } as unknown as AiCreditsStatus)
    expect(await checkAiCredits(unmanaged.container, none)).toBeNull()
    expect([...off.notifications, ...unmanaged.notifications, ...mails]).toEqual([])
    expect(off.ai.raiseCreditAlert).not.toHaveBeenCalled()
  })

  it("rings and mails each owner once on falling below the line, then stays quiet", async () => {
    const { container, notifications } = shop(ON)
    expect(await checkAiCredits(container, status(150))).toBe("low")
    expect(await checkAiCredits(container, status(120))).toBeNull()
    expect(await checkAiCredits(container, status(90))).toBeNull()
    expect(notifications).toEqual([
      expect.objectContaining({
        trigger_type: "ai.credits_low",
        idempotency_key: "ai.credits_low:2026-12-01:1",
        data: expect.objectContaining({
          kind: "ai_credits",
          level: "low",
          left: 150,
          threshold: 200,
        }) as unknown,
      }),
    ])
    expect(mails).toEqual([
      expect.objectContaining({ resource_id: "user_a", key: "low:2026-12-01:1" }),
      expect.objectContaining({ resource_id: "user_b", key: "low:2026-12-01:1" }),
    ])
    expect(mails[0]?.extra).toEqual({ level: "low", left: "150", threshold: "200" })
  })

  it("tells again at none, a second crossing", async () => {
    const { container, notifications } = shop(ON)
    await checkAiCredits(container, status(150))
    expect(await checkAiCredits(container, status(0))).toBe("empty")
    expect(await checkAiCredits(container, status(0))).toBeNull()
    expect(notifications.map((n) => n.idempotency_key)).toEqual([
      "ai.credits_low:2026-12-01:1",
      "ai.credits_empty:2026-12-01:2",
    ])
    expect(mails.map((m) => m.key)).toEqual([
      "low:2026-12-01:1",
      "low:2026-12-01:1",
      "empty:2026-12-01:2",
      "empty:2026-12-01:2",
    ])
  })

  it("goes straight to none when the credits run out at once", async () => {
    const { container, notifications } = shop(ON)
    expect(await checkAiCredits(container, status(0))).toBe("empty")
    expect(notifications.map((n) => n.trigger_type)).toEqual(["ai.credits_empty"])
  })

  it("forgets on a top-up without a word, so the next fall tells anew", async () => {
    const { container, ai, notifications } = shop(ON)
    await checkAiCredits(container, status(150))
    // A pack bought: above the line, lowered silently
    expect(await checkAiCredits(container, status(150, 500))).toBeNull()
    expect(ai.settleCreditAlert).toHaveBeenLastCalledWith("2026-12-01", "ok", 650)
    expect(ai.rows.get("2026-12-01")?.level).toBe("ok")
    expect(await checkAiCredits(container, status(100))).toBe("low")
    expect(notifications.map((n) => n.idempotency_key)).toEqual([
      "ai.credits_low:2026-12-01:1",
      "ai.credits_low:2026-12-01:2",
    ])
  })

  it("follows a top-up from none to low silently; the next none tells again", async () => {
    const { container, ai, notifications } = shop(ON)
    await checkAiCredits(container, status(0))
    expect(await checkAiCredits(container, status(100))).toBeNull()
    expect(ai.rows.get("2026-12-01")?.level).toBe("low")
    expect(await checkAiCredits(container, status(0))).toBe("empty")
    expect(notifications.map((n) => n.idempotency_key)).toEqual([
      "ai.credits_empty:2026-12-01:1",
      "ai.credits_empty:2026-12-01:2",
    ])
  })

  it("tells once when two charges cross together", async () => {
    const { container, notifications } = shop(ON)
    const told = await Promise.all([
      checkAiCredits(container, status(150)),
      checkAiCredits(container, status(140)),
    ])
    expect(told.filter((level) => level !== null)).toEqual(["low"])
    expect(notifications).toHaveLength(1)
    expect(mails).toHaveLength(2)
  })

  it("never throws: a failing wallet, store or mail is logged and the caller goes on", async () => {
    const { container, notifications } = shop(ON)
    mailFails = true
    expect(await checkAiCredits(container, status(150))).toBe("low")
    expect(notifications).toHaveLength(1)
    const broken = () => Promise.reject(new Error("control plane down"))
    await expect(checkAiCredits(container, broken)).resolves.toBeNull()
    const noStore = {
      resolve: (key: string): unknown => {
        if (key === AI_MODULE) {
          throw new Error("db down")
        }
        return container.resolve(key)
      },
    }
    await expect(checkAiCredits(noStore, status(10))).resolves.toBeNull()
  })

  it("mails the owners even when the bell cannot be written", async () => {
    const { container, bell, notifications } = shop(ON)
    bell.fails = true
    expect(await checkAiCredits(container, status(150))).toBe("low")
    expect(notifications).toEqual([])
    expect(mails.map((m) => m.resource_id)).toEqual(["user_a", "user_b"])
  })

  it("never tells twice in a period because the owner moved the threshold", async () => {
    const own: { low_alert: boolean; low_threshold: number | null } = {
      low_alert: true,
      low_threshold: null,
    }
    const { container, ai, notifications } = shop(own)
    expect(await checkAiCredits(container, status(150))).toBe("low")
    // The line lowered under the balance: fine now, but the balance did not go up
    own.low_threshold = 100
    expect(await checkAiCredits(container, status(150))).toBeNull()
    expect(ai.rows.get("2026-12-01")?.level).toBe("low")
    // …and back: still the same crossing, no second bell or mail
    own.low_threshold = null
    expect(await checkAiCredits(container, status(150))).toBeNull()
    // Charges after a moved line only follow the balance down
    own.low_threshold = 100
    expect(await checkAiCredits(container, status(120))).toBeNull()
    own.low_threshold = null
    expect(await checkAiCredits(container, status(120))).toBeNull()
    expect(notifications).toHaveLength(1)
    expect(mails).toHaveLength(2)
    expect(ai.rows.get("2026-12-01")).toMatchObject({ level: "low", left: 120, crossings: 1 })
  })
})
