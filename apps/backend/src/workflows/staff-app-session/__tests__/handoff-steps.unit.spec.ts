import { AUDIT_LOG_MODULE } from "../../../modules/audit-log"
import { STAFF_APP_SESSION_MODULE } from "../../../modules/staff-app-session"
import { redeemHandoff } from "../handoff-steps"

const staffStanding = jest.fn()
jest.mock("../../../api/http/staff-app-standing", () => ({
  ...jest.requireActual<object>("../../../api/http/staff-app-standing"),
  staffStanding: (...args: unknown[]) => staffStanding(...args) as unknown,
}))

/**
 * A handoff's redemption (adr/0094 Ek 2026-12-11b): the module's take
 * (once, unexpired; its statement is the module's test), then the
 * member's standing as at the handoff's making, then the audit entry.
 */

const MADE = new Date("2026-12-11T10:00:00.000Z")
const TAKEN = {
  id: "apphof_1",
  user_id: "user_1",
  auth_identity_id: "authid_1",
  mfa_challenge: { id: "mfach_1", methods: ["totp"] },
  created_at: MADE,
}
const FACTS = { request_id: "req_1", ip: "203.0.113.9", user_agent: "QT Panel" }

function container(taken: unknown) {
  const takeHandoff = jest.fn().mockResolvedValue(taken)
  const record = jest.fn().mockResolvedValue(undefined)
  return {
    takeHandoff,
    record,
    container: {
      resolve: (key: string) => {
        if (key === STAFF_APP_SESSION_MODULE) {
          return { takeHandoff }
        }
        if (key === AUDIT_LOG_MODULE) {
          return { record }
        }
        throw new Error(`unexpected ${key}`)
      },
    },
  }
}

beforeEach(() => {
  staffStanding.mockReset().mockResolvedValue("ok")
})

describe("redeemHandoff", () => {
  it("answers who it signs in and records the redemption", async () => {
    const fake = container(TAKEN)
    const now = new Date("2026-12-11T10:00:30.000Z")

    const redeemed = await redeemHandoff(fake.container, { hash: "hash-1", facts: FACTS }, now)

    expect(redeemed).toEqual({
      user_id: "user_1",
      auth_identity_id: "authid_1",
      mfa_challenge: { id: "mfach_1", methods: ["totp"] },
    })
    expect(fake.takeHandoff).toHaveBeenCalledWith({ hash: "hash-1", now })
    expect(fake.record).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "system",
        action: "staff_app.handoff_redeemed",
        actor_id: "user_1",
        resource_id: "apphof_1",
        ip: "203.0.113.9",
      })
    )
  })

  it("checks the member's standing as at the handoff's making", async () => {
    await redeemHandoff(container(TAKEN).container, { hash: "hash-1", facts: null })

    expect(staffStanding).toHaveBeenCalledWith(expect.anything(), {
      userId: "user_1",
      identityId: "authid_1",
      provedAt: Math.floor(MADE.getTime() / 1000),
    })
  })

  it("answers null for a handoff the module does not give (unknown, used, expired)", async () => {
    const fake = container(null)

    await expect(redeemHandoff(fake.container, { hash: "hash-x", facts: null })).resolves.toBeNull()
    expect(staffStanding).not.toHaveBeenCalled()
    expect(fake.record).not.toHaveBeenCalled()
  })

  it("answers null when the member no longer stands (password changed, off the team)", async () => {
    for (const standing of ["password_changed", "not_staff", "identity_missing"]) {
      staffStanding.mockResolvedValue(standing)
      const fake = container(TAKEN)

      await expect(
        redeemHandoff(fake.container, { hash: "hash-1", facts: null })
      ).resolves.toBeNull()
      expect(fake.record).not.toHaveBeenCalled()
    }
  })
})
