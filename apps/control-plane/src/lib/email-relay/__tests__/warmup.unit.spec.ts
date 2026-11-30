import { WARMUP_DONE_SENT, reputationHolds, warmupDay, warmupLimit } from "../warmup"
import type { WarmupState } from "../warmup"
import { WARMUP_CHECK_BATCH, checkWarmups } from "../warmup-check"
import type { WarmupCheckDeps } from "../warmup-check"

const DAY = 24 * 60 * 60 * 1000
const START = new Date("2026-11-01T09:00:00Z")
const at = (days: number) => new Date(START.getTime() + days * DAY)
const state = (overrides: Partial<WarmupState> = {}): WarmupState => ({
  startedAt: START,
  heldAt: null,
  override: null,
  // Volume never limits here: the day alone picks the step
  sent: 1_000_000,
  ...overrides,
})

describe("the marketing warm-up's steps (docs/27 M1)", () => {
  it("is on day 1 before its first message and on its first day", () => {
    expect(warmupDay(state({ startedAt: null }), at(5))).toBe(1)
    expect(warmupDay(state(), START)).toBe(1)
    expect(warmupDay(state(), at(0.9))).toBe(1)
    expect(warmupDay(state(), at(1))).toBe(2)
  })

  it.each([
    [0, 200],
    [2.5, 200],
    [3, 1000],
    [6.9, 1000],
    [7, 3000],
    [13.9, 3000],
    [14, 5000],
    [60, 5000],
  ])("allows on day offset %s: %s", (offset, limit) => {
    expect(warmupLimit(state(), at(offset), 5000)).toBe(limit)
  })

  it("starts at the first step for a shop that has sent nothing yet", () => {
    expect(warmupLimit(state({ startedAt: null }), at(30), 5000)).toBe(200)
  })

  it("never allows more than the day's cap", () => {
    expect(warmupLimit(state(), at(8), 500)).toBe(500)
    expect(warmupLimit(state({ override: 10_000 }), at(0), 5000)).toBe(5000)
  })

  it("takes the staff's own limit over the ramp, lower or higher", () => {
    expect(warmupLimit(state({ override: 50 }), at(30), 5000)).toBe(50)
    expect(warmupLimit(state({ override: 4000 }), at(0), 5000)).toBe(4000)
    expect(warmupLimit(state({ override: 0 }), at(0), 5000)).toBe(0)
  })

  it("climbs a step only once enough marketing went before it (security review ORTA-2)", () => {
    // Day 30, little sent: still the first steps, so a first big campaign is spread out
    expect(warmupLimit(state({ sent: 0 }), at(30), 5000)).toBe(200)
    expect(warmupLimit(state({ sent: 299 }), at(30), 5000)).toBe(200)
    expect(warmupLimit(state({ sent: 300 }), at(30), 5000)).toBe(1000)
    expect(warmupLimit(state({ sent: 2000 }), at(30), 5000)).toBe(3000)
    expect(warmupLimit(state({ sent: WARMUP_DONE_SENT - 1 }), at(30), 5000)).toBe(3000)
    expect(warmupLimit(state({ sent: WARMUP_DONE_SENT }), at(30), 5000)).toBe(5000)
    // Volume alone never skips the days
    expect(warmupLimit(state({ sent: WARMUP_DONE_SENT }), at(0), 5000)).toBe(200)
  })

  it("stays on the step it reached while held", () => {
    const held = state({ heldAt: at(2) })
    expect(warmupDay(held, at(20))).toBe(3)
    expect(warmupLimit(held, at(20), 5000)).toBe(200)
  })
})

describe("the warm-up's reputation line (adr/0050)", () => {
  it("holds past 5 % bounces or 0.3 % complaints, not at them", () => {
    expect(reputationHolds({ sent: 100, bounces: 5, complaints: 0 })).toBe(false)
    expect(reputationHolds({ sent: 100, bounces: 6, complaints: 0 })).toBe(true)
    expect(reputationHolds({ sent: 1000, bounces: 0, complaints: 3 })).toBe(false)
    expect(reputationHolds({ sent: 1000, bounces: 0, complaints: 4 })).toBe(true)
  })

  it("is clean with nothing against it, and held by suppressions with nothing sent", () => {
    expect(reputationHolds({ sent: 0, bounces: 0, complaints: 0 })).toBe(false)
    expect(reputationHolds({ sent: 0, bounces: 1, complaints: 0 })).toBe(true)
  })
})

describe("checkWarmups", () => {
  const NOW = at(5)

  function deps(
    senders: { id: string; tenant_id: string; held: Date | null; bad: boolean }[]
  ): WarmupCheckDeps & { holds: { id: string; held: boolean }[]; warned: string[] } {
    const holds: { id: string; held: boolean }[] = []
    const warned: string[] = []
    return {
      holds,
      warned,
      // One page by id, as the module's query reads it
      warmingSenders: ({ after, take }) =>
        Promise.resolve(
          senders
            .filter((sender) => sender.id > after)
            .sort((a, b) => (a.id < b.id ? -1 : 1))
            .slice(0, take)
            .map((sender) => ({
              id: sender.id,
              tenant_id: sender.tenant_id,
              warmup_started_at: START,
              warmup_held_at: sender.held,
            }))
        ),
      reputationSince: (tenantId) =>
        Promise.resolve(
          senders.find((sender) => sender.tenant_id === tenantId)?.bad
            ? { sent: 100, bounces: 10, complaints: 0 }
            : { sent: 100, bounces: 0, complaints: 0 }
        ),
      holdWarmup: (input) => {
        holds.push({ id: input.id, held: input.held })
        return Promise.resolve()
      },
      warn: (event) => warned.push(event),
    }
  }

  it("holds a ramp past the line once, lets a clean one go, leaves the rest", async () => {
    const check = deps([
      { id: "emsnd_a", tenant_id: "ten_a", held: null, bad: true },
      { id: "emsnd_b", tenant_id: "ten_b", held: at(1), bad: false },
      { id: "emsnd_c", tenant_id: "ten_c", held: at(1), bad: true },
      { id: "emsnd_d", tenant_id: "ten_d", held: null, bad: false },
    ])
    expect(await checkWarmups(check, NOW)).toEqual({ held: 1, released: 1 })
    expect(check.holds).toEqual([
      { id: "emsnd_a", held: true },
      { id: "emsnd_b", held: false },
    ])
    expect(check.warned).toEqual(["cp.email_warmup_held"])
  })

  it("reads every warming shop, past the first page (security review DÜŞÜK-3)", async () => {
    const many = Array.from({ length: WARMUP_CHECK_BATCH * 2 + 5 }, (_, index) => ({
      id: `emsnd_${String(index).padStart(4, "0")}`,
      tenant_id: `ten_${String(index)}`,
      held: null,
      bad: true,
    }))
    const check = deps(many)
    expect(await checkWarmups(check, NOW)).toEqual({ held: many.length, released: 0 })
    expect(new Set(check.holds.map((hold) => hold.id)).size).toBe(many.length)
  })
})
