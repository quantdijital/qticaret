import { Modules } from "@medusajs/framework/utils"
import { STAFF_ROLES_MODULE } from "../../../modules/staff-roles"
import { forgetPasswordChange } from "../password-epoch-cache"
import {
  credentialsStanding,
  passwordChangedAtOf,
  secondsAt,
  staffStanding,
} from "../staff-app-standing"

/**
 * Whether an app session or a sign-in still stands (security review of
 * PR #735, O2 and D2): the login exists, it was proved no earlier than
 * the last password change, and a token is minted only for a member with
 * a role. Reads that fail are thrown: the callers refuse.
 */

const CHANGED = "2026-12-11T10:00:00.000Z"
const CHANGED_S = Math.floor(new Date(CHANGED).getTime() / 1000)

function container(fake: {
  identity?: { id: string; app_metadata?: Record<string, unknown> | null } | null
  role?: string | null
  listFails?: Error
}) {
  const listAuthIdentities = jest.fn(() =>
    fake.listFails
      ? Promise.reject(fake.listFails)
      : Promise.resolve(fake.identity ? [fake.identity] : [])
  )
  const roleOf = jest.fn().mockResolvedValue(fake.role === undefined ? "admin" : fake.role)
  const resolve = (key: string) => {
    if (key === Modules.AUTH) {
      return { listAuthIdentities }
    }
    if (key === STAFF_ROLES_MODULE) {
      return { roleOf }
    }
    throw new Error(`unexpected ${key}`)
  }
  return { scope: { resolve } as never, listAuthIdentities, roleOf }
}

const changedIdentity = { id: "authid_1", app_metadata: { password_changed_at: CHANGED } }

beforeEach(() => {
  forgetPasswordChange("authid_1")
})

describe("passwordChangedAtOf", () => {
  it("reads the change in seconds, null for never, undefined for a login gone", async () => {
    await expect(
      passwordChangedAtOf(container({ identity: changedIdentity }).scope, "authid_1")
    ).resolves.toBe(CHANGED_S)
    forgetPasswordChange("authid_1")
    await expect(
      passwordChangedAtOf(container({ identity: { id: "authid_1" } }).scope, "authid_1")
    ).resolves.toBeNull()
    forgetPasswordChange("authid_1")
    await expect(
      passwordChangedAtOf(container({ identity: null }).scope, "authid_1")
    ).resolves.toBeUndefined()
  })

  it("holds a read a few seconds, but reads afresh when asked to", async () => {
    const first = container({ identity: changedIdentity })
    await passwordChangedAtOf(first.scope, "authid_1")
    await passwordChangedAtOf(first.scope, "authid_1")
    expect(first.listAuthIdentities).toHaveBeenCalledTimes(1)

    await passwordChangedAtOf(first.scope, "authid_1", { fresh: true })
    expect(first.listAuthIdentities).toHaveBeenCalledTimes(2)
  })

  it("throws a failed read (the caller refuses), and holds nothing", async () => {
    const failure = new Error("database down")
    await expect(
      passwordChangedAtOf(container({ listFails: failure }).scope, "authid_1")
    ).rejects.toBe(failure)
  })
})

describe("credentialsStanding", () => {
  it.each([
    ["proved before the change", CHANGED_S - 1, "password_changed"],
    ["proved in the change's own second (the new password's sign-in)", CHANGED_S, "ok"],
    ["proved after the change", CHANGED_S + 60, "ok"],
  ])("a session %s", async (_label, provedAt, expected) => {
    const { scope } = container({ identity: changedIdentity })

    await expect(
      credentialsStanding(scope, { identityId: "authid_1", provedAt, fresh: true })
    ).resolves.toBe(expected)
  })

  it("stands when the password never changed", async () => {
    const { scope } = container({ identity: { id: "authid_1", app_metadata: null } })

    await expect(credentialsStanding(scope, { identityId: "authid_1", provedAt: 1 })).resolves.toBe(
      "ok"
    )
  })

  it("refuses a login that is gone (PR #735 review D2: not let through)", async () => {
    const { scope } = container({ identity: null })

    await expect(
      credentialsStanding(scope, { identityId: "authid_1", provedAt: CHANGED_S })
    ).resolves.toBe("identity_missing")
  })
})

describe("staffStanding: what minting a token asks", () => {
  const input = { userId: "user_1", identityId: "authid_1", provedAt: CHANGED_S + 5 }

  it("stands for a member with a role whose sign-in follows the password change", async () => {
    const fake = container({ identity: changedIdentity, role: "staff" })

    await expect(staffStanding(fake.scope, input)).resolves.toBe("ok")
    expect(fake.roleOf).toHaveBeenCalledWith("user_1")
  })

  it("refuses a user with no role (removed from the team)", async () => {
    const fake = container({ identity: changedIdentity, role: null })

    await expect(staffStanding(fake.scope, input)).resolves.toBe("not_staff")
  })

  it("asks no role when the credentials already fail", async () => {
    const fake = container({ identity: changedIdentity })

    await expect(staffStanding(fake.scope, { ...input, provedAt: CHANGED_S - 5 })).resolves.toBe(
      "password_changed"
    )
    expect(fake.roleOf).not.toHaveBeenCalled()
  })

  it("reads the identity afresh, never from the few seconds' hold", async () => {
    const fake = container({ identity: changedIdentity })
    await staffStanding(fake.scope, input)
    await staffStanding(fake.scope, input)

    expect(fake.listAuthIdentities).toHaveBeenCalledTimes(2)
  })
})

describe("secondsAt", () => {
  it("counts a time in whole seconds, from a date or its text", () => {
    expect(secondsAt(new Date(CHANGED))).toBe(CHANGED_S)
    expect(secondsAt("2026-12-11T10:00:00.900Z")).toBe(CHANGED_S)
  })
})
