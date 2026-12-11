import { STAFF_APP_HANDOFF, staffAppHandoffRequestSchema } from "@qticaret/types/control-plane"
import { handoffHash, newHandoff } from "../handoff"
import { refreshHash } from "../tokens"

/** The one-step sign-in's handoff (adr/0094 Ek 2026-12-11b): its shape and its keyed hash. */

// Throwaway keys for these tests only
const KEY_A = Buffer.alloc(32, 1)
const KEY_B = Buffer.alloc(32, 2)

describe("newHandoff", () => {
  it("makes `qth1.` and 256 random bits, as the contract reads them", () => {
    const handoff = newHandoff()

    expect(handoff).toMatch(STAFF_APP_HANDOFF)
    expect(staffAppHandoffRequestSchema.safeParse({ handoff }).success).toBe(true)
  })

  it("never makes the same one twice", () => {
    const made = new Set(Array.from({ length: 200 }, () => newHandoff()))

    expect(made.size).toBe(200)
  })
})

describe("handoffHash", () => {
  it("is keyed: another key, another hash; the same key, the same hash", () => {
    const handoff = newHandoff()

    expect(handoffHash(handoff, KEY_A)).toBe(handoffHash(handoff, KEY_A))
    expect(handoffHash(handoff, KEY_A)).not.toBe(handoffHash(handoff, KEY_B))
    expect(handoffHash(handoff, KEY_A)).not.toContain(handoff.slice(5))
  })

  it("is of its own purpose: never a refresh token's hash of the same text", () => {
    const text = newHandoff()

    expect(handoffHash(text, KEY_A)).not.toBe(refreshHash(text, KEY_A))
  })

  it("reads the shop's PII_HASH_KEY when no key is given", () => {
    const handoff = newHandoff()

    expect(handoffHash(handoff)).toBe(handoffHash(handoff))
    expect(handoffHash(handoff)).not.toBe(handoffHash(newHandoff()))
  })
})
