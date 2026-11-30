import {
  CODE_ATTEMPTS_PER_ADDRESS,
  CODE_SENDS_PER_ADDRESS,
  CODE_SENDS_PER_SHOP,
  checkCode,
  takeCodeSend,
} from "../code-limits"
import type { CodeCounters } from "../code-limits"
import { CODE_MAX_ATTEMPTS } from "../codes"

const NOW = new Date("2026-11-30T10:00:00Z")

/** The module's counters as the database keeps them: each take one step, under its cap. */
function memory(
  code: { hash: string | null; expiresAt: Date | null } = {
    hash: "h-right",
    expiresAt: new Date(NOW.getTime() + 60_000),
  }
) {
  const counts = new Map<string, number>()
  const target = { attempts: 0 }
  const key = (k: { tenantId: string; scope: string; day: string }) =>
    `${k.tenantId}|${k.scope}|${k.day}`
  const counters: CodeCounters = {
    takeForwardCount: async (k, cap) => {
      await Promise.resolve()
      const taken = counts.get(key(k)) ?? 0
      if (taken >= cap) {
        return null
      }
      counts.set(key(k), taken + 1)
      return taken + 1
    },
    giveBackForwardCount: async (k) => {
      await Promise.resolve()
      counts.set(key(k), Math.max((counts.get(key(k)) ?? 0) - 1, 0))
    },
    takeCodeAttempt: async ({ max }) => {
      await Promise.resolve()
      if (target.attempts >= max) {
        return null
      }
      target.attempts += 1
      return { code_hash: code.hash, code_expires_at: code.expiresAt }
    },
  }
  return { counters, counts, target }
}

const send = (counters: CodeCounters, addressHash = "a1", tenantId = "ten_shop") =>
  takeCodeSend(counters, { tenantId, addressHash, now: NOW })

const attempt = (counters: CodeCounters, typedHash: string, addressHash = "a1") =>
  checkCode(counters, {
    tenantId: "ten_shop",
    targetId: "emfwt_1",
    addressHash,
    typedHash,
    now: NOW,
  })

describe("code e-mails a day (review O1)", () => {
  it("sends at most five a day to one address, however often it is removed and added", async () => {
    const { counters } = memory()
    for (let sent = 0; sent < CODE_SENDS_PER_ADDRESS; sent += 1) {
      expect(await send(counters)).toBeNull()
    }
    // Counted by the address's hash, not the target row: a new row counts on
    expect(await send(counters)).toBe("code_limit")
  })

  it("sends at most ten a day from one shop; a refused address gives the shop's back", async () => {
    const { counters, counts } = memory()
    for (let sent = 0; sent < CODE_SENDS_PER_ADDRESS; sent += 1) {
      expect(await send(counters, "a1")).toBeNull()
    }
    expect(await send(counters, "a1")).toBe("code_limit")
    expect(counts.get("ten_shop|codes|2026-11-30")).toBe(CODE_SENDS_PER_ADDRESS)
    for (let sent = 0; sent < CODE_SENDS_PER_SHOP - CODE_SENDS_PER_ADDRESS; sent += 1) {
      expect(await send(counters, `b${String(sent)}`)).toBeNull()
    }
    expect(await send(counters, "c")).toBe("code_limit")
    expect(await send(counters, "a1", "ten_other")).toBeNull()
  })
})

describe("code attempts (review O1, O2)", () => {
  it("verifies the right code and counts the attempt", async () => {
    const { counters, target } = memory()
    expect(await attempt(counters, "h-right")).toEqual({ kind: "verified" })
    expect(target.attempts).toBe(1)
  })

  it("counts wrong codes tried at once one by one: never more than five per code", async () => {
    const { counters, target } = memory()
    const answers = await Promise.all(Array.from({ length: 8 }, () => attempt(counters, "h-wrong")))
    expect(
      answers.filter((answer) => answer.kind === "refused" && answer.reason === "code_invalid")
    ).toHaveLength(CODE_MAX_ATTEMPTS)
    expect(
      answers.filter((answer) => answer.kind === "refused" && answer.reason === "code_attempts")
    ).toHaveLength(3)
    expect(target.attempts).toBe(CODE_MAX_ATTEMPTS)
    // The right code too, once the attempts are used up
    expect(await attempt(counters, "h-right")).toEqual({ kind: "refused", reason: "code_attempts" })
  })

  it("allows fifteen attempts a day per address in all, over new codes", async () => {
    const { counters, target } = memory()
    for (let tried = 0; tried < CODE_ATTEMPTS_PER_ADDRESS; tried += 1) {
      target.attempts = 0 // a new code each time
      expect(await attempt(counters, "h-wrong")).toEqual({
        kind: "refused",
        reason: "code_invalid",
      })
    }
    target.attempts = 0
    expect(await attempt(counters, "h-right")).toEqual({ kind: "refused", reason: "code_limit" })
  })

  it("refuses an expired code (its attempt counted)", async () => {
    const { counters, target } = memory({ hash: "h-right", expiresAt: NOW })
    expect(await attempt(counters, "h-right")).toEqual({ kind: "refused", reason: "code_expired" })
    expect(target.attempts).toBe(1)
  })
})
