import type { MedusaRequest } from "@medusajs/framework/http"
import { logger } from "../../../lib/logging"
import { RATE_LIMIT_PROFILES, createMemoryStore } from "../../../lib/security/rate-limit"
import { piiReveals } from "../pii-reveal-limit"
import { fakeResponse } from "./fakes"

const store = createMemoryStore()

jest.mock("../rate-limit", () => {
  const actual = jest.requireActual<Record<string, unknown>>("../rate-limit")
  const limit = actual["rateLimit"] as (
    profile: unknown,
    options: Record<string, unknown>
  ) => unknown
  return {
    ...actual,
    // The shared store, as a fresh one per file: nothing of another test's counts
    rateLimit: (profile: unknown, options: Record<string, unknown>) =>
      limit(profile, { ...options, store: () => store, scale: 1 }),
  }
})

const reveal = (member: string, ip: string) =>
  ({
    path: "/",
    originalUrl: "/admin/customers/cus_1/billing-profile/reveal",
    method: "POST",
    ip,
    headers: {},
    socket: {},
    body: {},
    requestId: "req-12345678",
    auth_context: { actor_type: "user", actor_id: member },
  }) as unknown as MedusaRequest

async function status(req: MedusaRequest): Promise<number> {
  const response = fakeResponse()
  const next = jest.fn()
  await piiReveals(req, response.res, next)
  return next.mock.calls.length > 0 ? 0 : response.status()
}

beforeEach(() => {
  jest.spyOn(logger, "info").mockImplementation(() => undefined)
})

afterEach(() => {
  jest.restoreAllMocks()
})

describe("piiReveals (security review 2026-12-07 L4)", () => {
  it("lets a member see twenty in a quarter hour from any address, not one more", async () => {
    const { max } = RATE_LIMIT_PROFILES.pii_reveal.perIdentityAnyIp
    const statuses: number[] = []
    for (let n = 0; n < max; n++) {
      statuses.push(await status(reveal("user_1", `203.0.113.${String(n % 3)}`)))
    }

    expect(max).toBe(20)
    expect(statuses.every((each) => each === 0)).toBe(true)
    expect(await status(reveal("user_1", "198.51.100.9"))).toBe(429)
    expect(await status(reveal("user_2", "203.0.113.0"))).toBe(0)
  })
})
