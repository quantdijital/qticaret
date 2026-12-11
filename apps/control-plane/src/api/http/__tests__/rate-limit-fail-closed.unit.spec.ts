import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { RateLimitStore } from "@qticaret/server-kit"
import { CP_RATE_LIMIT_PROFILES } from "../../../lib/rate-limit-profiles"
import { APP_ENTRY_ROUTE_MIDDLEWARES, appEntryProof } from "../app-entry"
import { rateLimit } from "../rate-limit"

/**
 * A rate-limit store that fails outright (PR #746 review): the staff app's
 * entry gate refuses (503) rather than letting a try through uncounted;
 * every other route keeps failing open, as before.
 */

// The store every limiter here reaches by default: one that cannot count
const broken: RateLimitStore = {
  hit: () => Promise.reject(new Error("store down")),
  peek: () => Promise.reject(new Error("store down")),
}

// A test key only (the per-e-mail limits' keyed hash); no Redis, so the default store is memory
jest.mock("../../../lib/env", () => {
  const actual: object = jest.requireActual("../../../lib/env")
  return {
    ...actual,
    isLocalEnv: () => true,
    parseEnv: () => ({ CP_HASH_KEY: "a".repeat(64), NODE_ENV: "test" }),
  }
})
jest.mock("@qticaret/server-kit", () => {
  const actual: object = jest.requireActual("@qticaret/server-kit")
  return { ...actual, createMemoryStore: () => broken }
})

const logs: string[] = []
const logger = {
  info: (line: string) => logs.push(line),
  warn: (line: string) => logs.push(line),
  error: (line: string) => logs.push(line),
}

function request(path: string) {
  return {
    originalUrl: path,
    method: "POST",
    body: { email: "sahip@atolye.test", password: "x" },
    ip: "203.0.113.7",
    socket: {},
    headers: {},
    scope: { resolve: () => logger },
  } as unknown as MedusaRequest
}

async function run(
  handler: (req: MedusaRequest, res: MedusaResponse, next: () => void) => unknown,
  path: string
) {
  const state: { status?: number; body?: { type?: string; message?: string } } = {}
  const res = {
    headersSent: false,
    setHeader: () => undefined,
    removeHeader: () => undefined,
    status(code: number) {
      state.status = code
      return res
    },
    json(body: { type?: string; message?: string }) {
      state.body = body
      return res
    },
  }
  const next = jest.fn()
  await handler(request(path), res as unknown as MedusaResponse, next)
  return { ...state, next }
}

describe("a rate-limit store that fails outright", () => {
  // The proof of work is no limit: with no proof it asks one before counting anything
  const limiters = APP_ENTRY_ROUTE_MIDDLEWARES.filter((route) => "methods" in route).flatMap(
    (route) =>
      route.middlewares
        .filter((middleware) => middleware !== appEntryProof)
        .map((middleware) => ({ path: route.matcher, middleware }))
  )

  it("closes every limit of the staff app's entry gate (503)", async () => {
    // Per address, per e-mail an hour, per e-mail a day (adr/0094 Ek 2026-12-11b)
    expect(limiters).toHaveLength(3)
    for (const { path, middleware } of limiters) {
      const out = await run(middleware, path)
      expect(out.next).not.toHaveBeenCalled()
      expect(out.status).toBe(503)
      expect(out.body).toMatchObject({ type: "unavailable", message: "errors.retry" })
    }
    expect(logs.join("\n")).toContain("rate_limit.store_failed")
  })

  it("still lets other routes through, as before", async () => {
    const admin = rateLimit(() => CP_RATE_LIMIT_PROFILES.admin_default)
    const out = await run(admin, "/admin/tenants")
    expect(out.next).toHaveBeenCalledWith()
    expect(out.status).toBeUndefined()
  })
})
