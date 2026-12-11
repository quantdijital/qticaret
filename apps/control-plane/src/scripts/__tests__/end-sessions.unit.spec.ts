import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { createMemorySessionIndex } from "../../lib/staff/session-index"
import { CP_AUDIT_MODULE } from "../../modules/cp-audit"
import { CP_PUSH_MODULE } from "../../modules/cp-push"
import { CP_STAFF_MODULE } from "../../modules/cp-staff"
import { EndSessionsError, endSessionsOf } from "../end-sessions"

/**
 * Break-glass (Ek C4, M2) and the push devices (PR #740 review O1): the
 * script ends a member's sessions and tokens and drops every push device
 * they registered, and the audit entry counts both.
 */

const index = createMemorySessionIndex()
jest.mock("../../lib/staff/session-index", () => {
  const actual = jest.requireActual<Record<string, unknown>>("../../lib/staff/session-index")
  return { ...actual, sessionIndex: () => index }
})
let redisUrl: string | undefined = "redis://localhost:6379"
jest.mock("../../lib/env", () => ({ parseEnv: () => ({ REDIS_URL: redisUrl }) }))

const USER = "user_01"
const OTHER = "user_02"

const setUp = (devices: { id: string; user_id: string }[]) => {
  const listUsers = jest.fn(({ email }: { email: string }) =>
    Promise.resolve(email === "staff@example.com" ? [{ id: USER }] : [])
  )
  const endTokens = jest.fn(() => Promise.resolve())
  const record = jest.fn(() => Promise.resolve())
  const listCpPushDevices = jest.fn(({ user_id }: { user_id: string }) =>
    Promise.resolve(devices.filter((row) => row.user_id === user_id).map(({ id }) => ({ id })))
  )
  const deleteCpPushDevices = jest.fn(() => Promise.resolve())
  const services: Record<string, unknown> = {
    [Modules.USER]: { listUsers },
    [CP_STAFF_MODULE]: { endTokens },
    [CP_AUDIT_MODULE]: { record },
    [CP_PUSH_MODULE]: { listCpPushDevices, deleteCpPushDevices },
  }
  const container = { resolve: (key: string) => services[key] } as unknown as MedusaContainer
  return { container, endTokens, record, deleteCpPushDevices }
}

describe("cp:end-sessions", () => {
  beforeEach(async () => {
    redisUrl = "redis://localhost:6379"
    await index.clear(USER)
    await index.clear(OTHER)
  })

  it("ends sessions and tokens and drops the member's push devices, counting both", async () => {
    await index.add(USER, "sid_a", 60_000)
    await index.add(USER, "sid_b", 60_000)
    await index.add(OTHER, "sid_c", 60_000)
    const { container, endTokens, record, deleteCpPushDevices } = setUp([
      { id: "dev_1", user_id: USER },
      { id: "dev_2", user_id: USER },
      { id: "dev_3", user_id: OTHER },
    ])

    const result = await endSessionsOf(container, "  Staff@Example.com ")

    expect(result).toEqual({ userId: USER, sessions: 2, pushDevices: 2 })
    expect(await index.list(USER)).toEqual([])
    expect(await index.list(OTHER)).toHaveLength(1)
    expect(endTokens).toHaveBeenCalledWith(USER)
    expect(deleteCpPushDevices).toHaveBeenCalledWith(["dev_1", "dev_2"])
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "cp_staff.sessions_ended",
        actor_type: "system",
        resource_id: USER,
        changes: { sessions: 2, push_devices: 2 },
      })
    )
  })

  it("records zero devices when the member registered none", async () => {
    const { container, record, deleteCpPushDevices } = setUp([{ id: "dev_3", user_id: OTHER }])

    const result = await endSessionsOf(container, "staff@example.com")

    expect(result.pushDevices).toBe(0)
    expect(deleteCpPushDevices).not.toHaveBeenCalled()
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ changes: { sessions: 0, push_devices: 0 } })
    )
  })

  it("refuses an unknown address and touches nothing", async () => {
    const { container, endTokens, deleteCpPushDevices } = setUp([{ id: "dev_1", user_id: USER }])

    await expect(endSessionsOf(container, "nobody@example.com")).rejects.toThrow(EndSessionsError)
    expect(endTokens).not.toHaveBeenCalled()
    expect(deleteCpPushDevices).not.toHaveBeenCalled()
  })

  it("refuses without Redis, where sessions live in another process's memory", async () => {
    redisUrl = undefined
    const { container, deleteCpPushDevices } = setUp([{ id: "dev_1", user_id: USER }])

    await expect(endSessionsOf(container, "staff@example.com")).rejects.toThrow(EndSessionsError)
    expect(deleteCpPushDevices).not.toHaveBeenCalled()
  })
})
