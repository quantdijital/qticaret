import { endpointHashOf } from "../../../lib/cp-push/seal"
import { checkRenewal, renewalDecision } from "../renewal"

/**
 * A service worker's renewal (`pushsubscriptionchange`): taken only for the
 * caller's own device. The old subscription's row is theirs (replaced), or
 * with no row for it the new one's row already is; anything else refused.
 */

// The hash needs CP_HASH_KEY: here an address hashes to itself
jest.mock("../../../lib/cp-push/seal", () => ({ endpointHashOf: jest.fn((e: string) => e) }))

const OLD = "https://fcm.googleapis.com/fcm/send/old"
const NEW = "https://fcm.googleapis.com/fcm/send/new"

describe("renewalDecision", () => {
  it("replaces the caller's own old row", () => {
    expect(renewalDecision({ id: "dev_1", user_id: "cpu_me" }, null, "cpu_me")).toEqual({
      allowed: true,
      replaces_id: "dev_1",
    })
  })

  it("refuses another member's old row, whatever the new one is", () => {
    expect(renewalDecision({ id: "dev_1", user_id: "cpu_other" }, null, "cpu_me")).toEqual({
      allowed: false,
    })
    expect(
      renewalDecision(
        { id: "dev_1", user_id: "cpu_other" },
        { id: "dev_2", user_id: "cpu_me" },
        "cpu_me"
      )
    ).toEqual({ allowed: false })
  })

  it("with no old row, takes it only when the new address is already the caller's", () => {
    expect(renewalDecision(null, { id: "dev_2", user_id: "cpu_me" }, "cpu_me")).toEqual({
      allowed: true,
      replaces_id: null,
    })
    expect(renewalDecision(null, { id: "dev_2", user_id: "cpu_other" }, "cpu_me")).toEqual({
      allowed: false,
    })
    expect(renewalDecision(null, null, "cpu_me")).toEqual({ allowed: false })
  })
})

describe("checkRenewal", () => {
  const rows = new Map<string, { id: string; user_id: string }>()
  const service = {
    deviceByHash: jest.fn((hash: string) => Promise.resolve(rows.get(hash) ?? null)),
  }
  const container = { resolve: () => service }

  beforeEach(() => {
    rows.clear()
    service.deviceByHash.mockClear()
  })

  it("gives the row an own old subscription replaces", async () => {
    rows.set(OLD, { id: "dev_old", user_id: "cpu_me" })
    await expect(checkRenewal(container, "cpu_me", NEW, OLD)).resolves.toBe("dev_old")
    // The old row decides: the new one is not looked at
    expect(service.deviceByHash).toHaveBeenCalledTimes(1)
    expect(endpointHashOf).toHaveBeenCalledWith(OLD)
  })

  it("refuses another member's old subscription with cp.push_renewal_refused", async () => {
    rows.set(OLD, { id: "dev_old", user_id: "cpu_other" })
    rows.set(NEW, { id: "dev_new", user_id: "cpu_me" })
    await expect(checkRenewal(container, "cpu_me", NEW, OLD)).rejects.toMatchObject({
      type: "not_allowed",
      message: "cp.push_renewal_refused",
    })
  })

  it("with the old one unknown, accepts only a new address already the caller's", async () => {
    rows.set(NEW, { id: "dev_new", user_id: "cpu_me" })
    await expect(checkRenewal(container, "cpu_me", NEW, OLD)).resolves.toBeNull()
    await expect(checkRenewal(container, "cpu_me", NEW, null)).resolves.toBeNull()
    rows.set(NEW, { id: "dev_new", user_id: "cpu_other" })
    await expect(checkRenewal(container, "cpu_me", NEW, OLD)).rejects.toMatchObject({
      message: "cp.push_renewal_refused",
    })
    rows.clear()
    await expect(checkRenewal(container, "cpu_me", NEW, null)).rejects.toMatchObject({
      message: "cp.push_renewal_refused",
    })
  })
})
