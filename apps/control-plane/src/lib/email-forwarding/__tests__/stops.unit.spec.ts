import { FORWARD_AUTO_OFF_AT, applyForwardStop, stopCounterScope } from "../stops"
import type { ForwardStopDeps } from "../stops"

/**
 * PR #582 security review O-1, O-2: a forward's bounce or complaint stops
 * the shop's own target, and too many in a day turn the shop's forwarding
 * off. Another shop's target at the same address is never touched.
 */

const NOW = new Date("2026-11-30T10:00:00Z")

function memory() {
  // tenant → address → stopped reason
  const targets = new Map<string, Map<string, string | null>>([
    ["ten_a", new Map([["victim@mail.example", null]])],
    ["ten_b", new Map([["victim@mail.example", null]])],
  ])
  const counts = new Map<string, number>()
  const enabled = new Map([
    ["ten_a", true],
    ["ten_b", true],
  ])
  const offReasons = new Map<string, string>()
  const deps: ForwardStopDeps = {
    stopTarget: (tenantId, address, reason) => {
      const shop = targets.get(tenantId)
      if (!shop?.has(address)) {
        return Promise.resolve(false)
      }
      shop.set(address, reason)
      return Promise.resolve(true)
    },
    countToday: (tenantId, scope, day) => {
      const key = `${tenantId}|${scope}|${day}`
      counts.set(key, (counts.get(key) ?? 0) + 1)
      return Promise.resolve(counts.get(key) ?? 0)
    },
    turnOff: (tenantId, reason) => {
      if (!enabled.get(tenantId)) {
        return Promise.resolve(false)
      }
      enabled.set(tenantId, false)
      offReasons.set(tenantId, reason)
      return Promise.resolve(true)
    },
  }
  return { deps, targets, counts, enabled, offReasons }
}

describe("a forward's bounce or complaint (review O-1)", () => {
  it("stops that shop's target alone, never another shop's at the same address", async () => {
    const m = memory()
    const out = await applyForwardStop(
      m.deps,
      { tenantId: "ten_a", address: "victim@mail.example", reason: "complaint" },
      NOW
    )
    expect(out).toEqual({ stopped: true, turnedOff: null })
    expect(m.targets.get("ten_a")?.get("victim@mail.example")).toBe("complaint")
    expect(m.targets.get("ten_b")?.get("victim@mail.example")).toBeNull()
    expect(m.enabled.get("ten_b")).toBe(true)
  })

  it("counts one with no target left (removed since) all the same", async () => {
    const m = memory()
    const out = await applyForwardStop(
      m.deps,
      { tenantId: "ten_a", address: "gone@mail.example", reason: "bounce" },
      NOW
    )
    expect(out.stopped).toBe(false)
    expect(m.counts.get(`ten_a|${stopCounterScope("bounce")}|2026-11-30`)).toBe(1)
  })
})

describe("too many in a day turn the shop's forwarding off (review O-2)", () => {
  it.each([
    ["complaint", "complaints"],
    ["bounce", "bounces"],
  ] as const)("at the %s limit, once; the other shop keeps forwarding", async (reason, off) => {
    const m = memory()
    const limit = FORWARD_AUTO_OFF_AT[off]
    const outcomes = []
    for (let n = 0; n < limit + 1; n += 1) {
      outcomes.push(
        await applyForwardStop(
          m.deps,
          { tenantId: "ten_a", address: `x${String(n)}@m.example`, reason },
          NOW
        )
      )
    }
    expect(outcomes.slice(0, limit - 1).every((o) => o.turnedOff === null)).toBe(true)
    expect(outcomes[limit - 1]?.turnedOff).toBe(off)
    // Off already: no second turn-off (one audit row, one log)
    expect(outcomes[limit]?.turnedOff).toBeNull()
    expect(m.enabled.get("ten_a")).toBe(false)
    expect(m.offReasons.get("ten_a")).toBe(off)
    expect(m.enabled.get("ten_b")).toBe(true)
  })

  it("counts complaints and bounces apart, a day at a time", async () => {
    const m = memory()
    const at = (day: string) => new Date(`${day}T12:00:00Z`)
    for (const day of ["2026-11-28", "2026-11-29", "2026-11-30"]) {
      for (let n = 0; n < FORWARD_AUTO_OFF_AT.complaints - 1; n += 1) {
        await applyForwardStop(
          m.deps,
          { tenantId: "ten_a", address: "a@m.example", reason: "complaint" },
          at(day)
        )
      }
    }
    for (let n = 0; n < FORWARD_AUTO_OFF_AT.complaints; n += 1) {
      await applyForwardStop(
        m.deps,
        { tenantId: "ten_a", address: "a@m.example", reason: "bounce" },
        NOW
      )
    }
    expect(m.enabled.get("ten_a")).toBe(true)
    expect(stopCounterScope("complaint")).not.toBe(stopCounterScope("bounce"))
  })
})
