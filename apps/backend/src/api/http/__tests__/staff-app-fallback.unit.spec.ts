import type { MedusaRequest } from "@medusajs/framework/http"
import { logger } from "../../../lib/logging"
import { MAX_BITS, solveChallenge } from "../../../lib/security/challenge"
import { createMemoryStore } from "../../../lib/security/rate-limit"
import { createTurnstileClient } from "../../../lib/security/turnstile"
import { APP_FALLBACK_BITS, APP_LOG_EVERY, APP_SPIKE_THRESHOLD } from "../staff-app-fallback"
import { requireTurnstile, resetTurnstile } from "../turnstile"
import { fakeResponse } from "./fakes"

let now = 0
const store = createMemoryStore(() => now)
let mockBucket = "203.0.113.0"

jest.mock("../rate-limit", () => ({
  sharedRateLimitStore: () => store,
  clientBucket: () => mockBucket,
}))

// Made-up values in Cloudflare's shape, for these fakes only
const SITE = "0x4AAAAAAAmadeUpSiteKeyForUnit"
const SECRET = "0x4AAAAAAAmadeUpSecretForUnitTests"
const APP = "capacitor://localhost"

interface Answer {
  message?: string
  challenge?: { token: string; salt: string; bits: number }
}

async function run(
  gate: ReturnType<typeof requireTurnstile>,
  headers: Record<string, string>
): Promise<{ status: number; body: Answer }> {
  const response = fakeResponse()
  const next = jest.fn<undefined, unknown[]>()
  const req = {
    path: "/auth/user/emailpass",
    originalUrl: "/auth/user/emailpass",
    method: "POST",
    headers,
    ip: "203.0.113.9",
    socket: {},
    body: {},
    scope: { resolve: () => ({ getSection: () => Promise.resolve({}) }) },
  } as unknown as MedusaRequest
  await gate(req, response.res, next)
  expect(next.mock.calls.every((call) => call.length === 0)).toBe(true)
  return {
    status: next.mock.calls.length > 0 ? 0 : response.status(),
    body: response.body() as Answer,
  }
}

const before = { ...process.env }
let info: jest.SpyInstance
let warn: jest.SpyInstance

beforeEach(() => {
  now += 24 * 60 * 60 * 1000
  mockBucket = "203.0.113.0"
  process.env["TURNSTILE_SITE_KEY"] = SITE
  process.env["TURNSTILE_SECRET_KEY"] = SECRET
  process.env["STAFF_APP_ORIGINS"] = `${APP},https://localhost`
  resetTurnstile()
  info = jest.spyOn(logger, "info").mockImplementation(() => undefined)
  warn = jest.spyOn(logger, "warn").mockImplementation(() => undefined)
})

afterEach(() => {
  process.env = { ...before }
  resetTurnstile()
  jest.restoreAllMocks()
})

// The latest `security.staff_app_fallback` line logged
const lastAppAsk = () =>
  info.mock.calls
    .map(([line]) => line as { event?: string })
    .filter((line) => line.event === "security.staff_app_fallback")
    .pop()

const bitsAsked = async (gate: ReturnType<typeof requireTurnstile>) =>
  (await run(gate, { origin: APP })).body.challenge?.bits

describe("the staff app's fallback (adr/0094 Ek 2026-12-11 §3, hardened)", () => {
  it("starts harder than Cloudflare's stand-in and keeps the per-address steps on top", async () => {
    const gate = requireTurnstile("staff_login")
    const bits: (number | undefined)[] = []
    for (let n = 0; n < 12; n++) {
      bits.push(await bitsAsked(gate))
    }

    expect(APP_FALLBACK_BITS).toBe(21)
    expect(bits.slice(0, 3)).toEqual([21, 21, 21])
    expect(bits.slice(3, 10)).toEqual(Array<number>(7).fill(23))
    // 25 held to the challenge's bound
    expect(bits.slice(10)).toEqual([MAX_BITS, MAX_BITS])
  })

  it("logs a window's first ask with the gate, bits and count only, never the address", async () => {
    await bitsAsked(requireTurnstile("staff_login"))

    expect(info).toHaveBeenCalledWith({
      event: "security.staff_app_fallback",
      gate: "staff_login",
      bits: APP_FALLBACK_BITS,
      spike: false,
      count: 1,
    })
    expect(JSON.stringify(info.mock.calls)).not.toContain("203.0.113")
  })

  it("logs only a sample of the asks, so an attack does not swell the logs", async () => {
    const gate = requireTurnstile("staff_login")
    for (let n = 0; n < APP_LOG_EVERY * 2 + 1; n++) {
      mockBucket = `198.51.100.${String(n)}`
      await bitsAsked(gate)
    }
    const counts = info.mock.calls
      .map(([line]) => line as { event?: string; count?: number })
      .filter((line) => line.event === "security.staff_app_fallback")
      .map((line) => line.count)
    expect(counts).toEqual([1, APP_LOG_EVERY, APP_LOG_EVERY * 2])
  })

  it("warns once a window past the gate-wide threshold, asking no more of anyone", async () => {
    const gate = requireTurnstile("staff_login")
    const bits: (number | undefined)[] = []
    // A new address each time: no address is past its own steps
    for (let n = 0; n < APP_SPIKE_THRESHOLD + 3; n++) {
      mockBucket = `198.51.${String(Math.floor(n / 250))}.${String(n % 250)}`
      bits.push(await bitsAsked(gate))
    }

    // An alarm only: a few addresses asking free challenges cannot make real users pay more
    expect(bits.every((b) => b === APP_FALLBACK_BITS)).toBe(true)
    const spikes = warn.mock.calls.filter(
      ([line]) => (line as { event?: string }).event === "security.staff_app_fallback_spike"
    )
    expect(spikes).toEqual([
      [
        {
          event: "security.staff_app_fallback_spike",
          gate: "staff_login",
          threshold: APP_SPIKE_THRESHOLD,
          window_minutes: 15,
        },
      ],
    ])

    // A new window counts afresh
    now += 15 * 60 * 1000 + 1
    mockBucket = "192.0.2.1"
    expect(await bitsAsked(gate)).toBe(APP_FALLBACK_BITS)
    expect(lastAppAsk()).toMatchObject({ spike: false, count: 1 })
  })

  it("does not count Cloudflare's stand-in towards the app's threshold", async () => {
    resetTurnstile(
      createTurnstileClient({
        sleep: () => Promise.resolve(),
        transport: () => Promise.reject(new Error("timeout")),
      })
    )
    const gate = requireTurnstile("staff_login")
    const asked = await run(gate, { "x-turnstile-token": "tok-1" })

    expect(asked.body.challenge?.bits).toBe(18)
    expect(info).not.toHaveBeenCalledWith(
      expect.objectContaining({ event: "security.staff_app_fallback" })
    )
  })
})

describe("the app path's proof is answered with no less than its start", () => {
  it("refuses a cheaper proof from Cloudflare's stand-in carried to the app path", async () => {
    resetTurnstile(
      createTurnstileClient({
        sleep: () => Promise.resolve(),
        transport: () => Promise.reject(new Error("timeout")),
      })
    )
    const gate = requireTurnstile("staff_login")
    mockBucket = "198.51.100.8"
    const cheap = (await run(gate, { "x-turnstile-token": "tok-3" })).body.challenge
    if (!cheap) {
      throw new Error("no challenge")
    }
    expect(cheap.bits).toBeLessThan(APP_FALLBACK_BITS)
    const answer = `${cheap.token}.${solveChallenge(cheap.salt, cheap.bits)}`

    // Claiming the app's origin: 18 bits are not enough there
    expect((await run(gate, { origin: APP, "x-turnstile-fallback": answer })).status).toBe(428)
    // The same proof without that claim still counts, once
    expect((await run(gate, { "x-turnstile-fallback": answer })).status).toBe(0)
  })
})

describe("the app path is asked its own start whatever stands in for Turnstile (L4, PR #745)", () => {
  it("asks the app's bits when no keys are set, and that proof passes", async () => {
    delete process.env["TURNSTILE_SITE_KEY"]
    delete process.env["TURNSTILE_SECRET_KEY"]
    jest.spyOn(logger, "error").mockImplementation(() => undefined)
    resetTurnstile()
    const gate = requireTurnstile("staff_login")
    mockBucket = "198.51.100.9"
    const asked = await run(gate, { origin: APP })
    const challenge = asked.body.challenge
    if (!challenge) {
      throw new Error("no challenge")
    }
    expect(asked.status).toBe(428)
    expect(challenge.bits).toBe(APP_FALLBACK_BITS)
    const answer = `${challenge.token}.${solveChallenge(challenge.salt, challenge.bits)}`
    expect((await run(gate, { origin: APP, "x-turnstile-fallback": answer })).status).toBe(0)
  })

  it("asks the app's bits when Cloudflare cannot answer an app request with a token", async () => {
    resetTurnstile(
      createTurnstileClient({
        sleep: () => Promise.resolve(),
        transport: () => Promise.reject(new Error("timeout")),
      })
    )
    mockBucket = "198.51.100.10"
    const asked = await run(requireTurnstile("staff_login"), {
      origin: APP,
      "x-turnstile-token": "tok-4",
    })
    expect(asked.body.challenge?.bits).toBe(APP_FALLBACK_BITS)
  })
})

describe("the fallback's proof is bound to the address it was given to", () => {
  it("passes from the asking address, never from another", async () => {
    resetTurnstile(
      createTurnstileClient({
        sleep: () => Promise.resolve(),
        transport: () => Promise.reject(new Error("timeout")),
      })
    )
    const gate = requireTurnstile("checkout")
    // A fresh address is asked the cheapest proof
    mockBucket = "198.51.100.7"
    const challenge = (await run(gate, { "x-turnstile-token": "tok-2" })).body.challenge
    if (!challenge) {
      throw new Error("no challenge")
    }
    const answer = `${challenge.token}.${solveChallenge(challenge.salt, challenge.bits)}`

    // Carried to another address (one already asked harder ones): no proof there
    mockBucket = "203.0.113.0"
    expect((await run(gate, { "x-turnstile-fallback": answer })).status).toBe(428)
    // From its own address it still counts, once
    mockBucket = "198.51.100.7"
    expect((await run(gate, { "x-turnstile-fallback": answer })).status).toBe(0)
  })
})
