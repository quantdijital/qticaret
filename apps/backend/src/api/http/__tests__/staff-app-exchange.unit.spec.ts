import { createHash } from "node:crypto"
import type { MedusaRequest } from "@medusajs/framework/http"
import { createMemoryStore } from "../../../lib/security/rate-limit"
import type { RateLimitStore } from "../../../lib/security/rate-limit"
import { logger } from "../../../lib/logging"
import { exchangeKeyOf, exchangeOnce, requireStaffStanding } from "../staff-app-exchange"
import { fakeRequest, fakeResponse } from "./fakes"

/**
 * `POST /auth/app-session`'s checks after Medusa's authentication
 * (security review of PR #735): the sign-in still stands (D2) and each
 * sign-in token is exchanged once (D1).
 */

// Security headers read the environment; they are not what is tested here
jest.mock("../security-headers", () => ({ applySecurityHeaders: () => undefined }))
const standing = jest.fn<Promise<string>, [unknown, Record<string, unknown>]>()
jest.mock("../staff-app-standing", () => ({
  staffStanding: (container: unknown, input: Record<string, unknown>) => standing(container, input),
}))

const TOKEN = "header.sign-in-claims.signature"

function request(fake: { auth?: Record<string, unknown>; token?: string | null }) {
  return {
    ...fakeRequest({ path: "/auth/app-session", method: "POST" }),
    headers: fake.token === null ? {} : { authorization: `Bearer ${fake.token ?? TOKEN}` },
    ...(fake.auth ? { auth_context: fake.auth } : {}),
    scope: { resolve: () => ({}) },
  } as unknown as MedusaRequest
}

async function run(
  middleware: (req: MedusaRequest, res: never, next: jest.Mock) => unknown,
  req: MedusaRequest
) {
  const response = fakeResponse()
  const next = jest.fn<undefined, [unknown?]>()
  await middleware(req, response.res as never, next)
  const body = response.body() as { message?: string; code?: string } | undefined
  return {
    next,
    passed: next.mock.calls.length > 0 && next.mock.calls[0]?.[0] === undefined,
    status: response.status(),
    message: body?.code ?? body?.message,
  }
}

const signIn = {
  actor_type: "user",
  actor_id: "user_1",
  auth_identity_id: "authid_1",
  iat: 1_765_447_200,
}

beforeEach(() => {
  jest.spyOn(logger, "info").mockImplementation(() => undefined)
  jest.spyOn(logger, "warn").mockImplementation(() => undefined)
  standing.mockReset().mockResolvedValue("ok")
})

afterEach(() => {
  jest.restoreAllMocks()
})

describe("requireStaffStanding (D2)", () => {
  it("passes a sign-in that stands, checked with the token's own time", async () => {
    const result = await run(requireStaffStanding, request({ auth: signIn }))

    expect(result.passed).toBe(true)
    expect(standing).toHaveBeenCalledWith(expect.anything(), {
      userId: "user_1",
      identityId: "authid_1",
      provedAt: signIn.iat,
    })
  })

  it.each(["password_changed", "identity_missing", "not_staff"])(
    "refuses a sign-in whose standing is %s, with the one 401",
    async (verdict) => {
      standing.mockResolvedValue(verdict)

      expect(await run(requireStaffStanding, request({ auth: signIn }))).toMatchObject({
        passed: false,
        status: 401,
        message: "staff_app.sign_in_required",
      })
    }
  )

  it("refuses a token without its identity or time, asking nothing", async () => {
    const noIdentity = { ...signIn, auth_identity_id: undefined }

    expect((await run(requireStaffStanding, request({ auth: noIdentity }))).status).toBe(401)
    expect(standing).not.toHaveBeenCalled()
  })

  it("hands a failed read to the error handler (fails closed)", async () => {
    const failure = new Error("database down")
    standing.mockRejectedValue(failure)

    const result = await run(requireStaffStanding, request({ auth: signIn }))

    expect(result.passed).toBe(false)
    expect(result.next).toHaveBeenCalledWith(failure)
  })
})

describe("exchangeOnce (D1): one sign-in token, one app session", () => {
  it("takes a sign-in token the first time and refuses it the second", async () => {
    const store = createMemoryStore()
    const once = exchangeOnce(() => store)

    expect((await run(once, request({}))).passed).toBe(true)
    expect(await run(once, request({}))).toMatchObject({
      passed: false,
      status: 401,
      message: "staff_app.sign_in_required",
    })
  })

  it("counts each token on its own", async () => {
    const store = createMemoryStore()
    const once = exchangeOnce(() => store)

    expect((await run(once, request({ token: `${TOKEN}a` }))).passed).toBe(true)
    expect((await run(once, request({ token: `${TOKEN}b` }))).passed).toBe(true)
  })

  it("remembers the token's SHA-256 for ten minutes, never the token", async () => {
    const hit = jest.fn().mockResolvedValue({ count: 1, resetMs: 0 })
    const store = { hit, peek: jest.fn() } as unknown as RateLimitStore

    await run(
      exchangeOnce(() => store),
      request({})
    )

    const digest = createHash("sha256").update(TOKEN).digest("hex")
    expect(hit).toHaveBeenCalledWith(`staff_app:exchange:${digest}`, 10 * 60 * 1000)
    expect(exchangeKeyOf(TOKEN)).not.toContain(TOKEN)
  })

  it("refuses when the store fails: never a second exchange let through", async () => {
    const failure = new Error("redis down")
    const store: RateLimitStore = { hit: jest.fn().mockRejectedValue(failure), peek: jest.fn() }

    const result = await run(
      exchangeOnce(() => store),
      request({})
    )

    expect(result.passed).toBe(false)
    expect(result.next).toHaveBeenCalledWith(failure)
  })

  it("refuses a request without a bearer token", async () => {
    const store = createMemoryStore()

    expect(
      (
        await run(
          exchangeOnce(() => store),
          request({ token: null })
        )
      ).status
    ).toBe(401)
  })
})
