import type { MedusaRequest } from "@medusajs/framework/http"
import { logger } from "../../../lib/logging"
import {
  endAppSessions,
  endOtherAppSessions,
  endOtherAppSessionsBefore,
  guardAppSession,
  keepRequestingAppSession,
  openAppSessionCount,
  requireAppToken,
  requireSignInToken,
} from "../staff-app-session"
import { fakeRequest, fakeResponse } from "./fakes"

// Security headers read the environment; they are not what is tested here
jest.mock("../security-headers", () => ({ applySecurityHeaders: () => undefined }))
const runWorkflow = jest.fn<Promise<unknown>, [{ input: Record<string, unknown> }]>()
const runReopen = jest.fn<Promise<unknown>, [{ input: Record<string, unknown> }]>()
jest.mock("../../../workflows/staff-app-session", () => ({
  endStaffAppSessionsWorkflow: () => ({ run: runWorkflow }),
  reopenStaffAppSessionWorkflow: () => ({ run: runReopen }),
}))
// Its own reads are its own spec's (staff-app-standing.unit.spec.ts)
const standing = jest.fn<Promise<string>, [unknown, Record<string, unknown>]>()
jest.mock("../staff-app-standing", () => ({
  credentialsStanding: (container: unknown, input: Record<string, unknown>) =>
    standing(container, input),
  secondsAt: (at: Date | string) => Math.floor(new Date(at).getTime() / 1000),
}))
jest.mock("../audit/context", () => ({
  auditContext: () => ({ request_id: "req_1", ip: "203.0.113.9", user_agent: "QT Panel" }),
}))

const SESSION = "appses_01JTESTSESSION0000000000"

/** A bearer token whose claims are these; its signature is Medusa's to check, not the guard's. */
const bearer = (claims: Record<string, unknown>) =>
  `Bearer x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.sig`

interface Fake {
  path?: string
  method?: string
  claims?: Record<string, unknown> | null
  /** Medusa's verified auth context, once `authenticate` ran. */
  auth?: Record<string, unknown>
  session?: { id: string; user_id: string; auth_identity_id?: string; opened_at?: Date } | null
  openSession?: jest.Mock
}

function request(fake: Fake) {
  const openSession = fake.openSession ?? jest.fn().mockResolvedValue(fake.session ?? null)
  const sessions = { openSession, openCount: jest.fn().mockResolvedValue(2) }
  const req = {
    ...fakeRequest({ path: fake.path ?? "/admin/orders", method: fake.method ?? "GET" }),
    headers: fake.claims ? { authorization: bearer(fake.claims) } : {},
    ...(fake.auth ? { auth_context: fake.auth } : {}),
    scope: { resolve: () => sessions },
  } as unknown as MedusaRequest
  return { req, sessions }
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

const appClaims = (fields: Record<string, unknown> = {}) => ({
  actor_id: "user_1",
  actor_type: "user",
  qt_app_session: SESSION,
  ...fields,
})

beforeEach(() => {
  jest.spyOn(logger, "info").mockImplementation(() => undefined)
  jest.spyOn(logger, "warn").mockImplementation(() => undefined)
  runWorkflow.mockReset()
  runReopen.mockReset()
  standing.mockReset().mockResolvedValue("ok")
})

afterEach(() => {
  jest.restoreAllMocks()
})

describe("guardAppSession: every app request reads its session (adr/0094 Ek 2026-12-11 §2)", () => {
  it("lets an open session of the token's member through", async () => {
    const { req, sessions } = request({
      claims: appClaims(),
      session: { id: SESSION, user_id: "user_1" },
    })

    expect((await run(guardAppSession, req)).passed).toBe(true)
    expect(sessions.openSession).toHaveBeenCalledWith(SESSION)
  })

  it.each([
    ["no credential", null],
    ["a plain Medusa token", { actor_id: "user_1", actor_type: "user" }],
  ])("leaves %s to the routes' own checks, reading no session", async (_label, claims) => {
    const { req, sessions } = request({ claims })

    expect((await run(guardAppSession, req)).passed).toBe(true)
    expect(sessions.openSession).not.toHaveBeenCalled()
  })

  it("refuses an ended, expired or missing session at once, not at the token's exp", async () => {
    // openSession gives null for each of them (the module's own test)
    const { req } = request({ claims: appClaims(), session: null })

    const result = await run(guardAppSession, req)

    expect(result.passed).toBe(false)
    expect(result.status).toBe(401)
    expect(result.message).toBe("staff_app.session_ended")
  })

  it("refuses a session that belongs to another member", async () => {
    const { req } = request({
      claims: appClaims({ actor_id: "user_2" }),
      session: { id: SESSION, user_id: "user_1" },
    })

    expect(await run(guardAppSession, req)).toMatchObject({
      passed: false,
      status: 401,
      message: "staff_app.session_ended",
    })
  })

  it("checks the session again on each request: ended after the first, refused on the second", async () => {
    const openSession = jest
      .fn()
      .mockResolvedValueOnce({ id: SESSION, user_id: "user_1" })
      .mockResolvedValueOnce(null)
    const first = request({ claims: appClaims(), openSession })
    const second = request({ claims: appClaims(), openSession })

    expect((await run(guardAppSession, first.req)).passed).toBe(true)
    expect((await run(guardAppSession, second.req)).status).toBe(401)
  })

  it.each(["/auth/token/refresh", "/auth/session"])(
    "closes Medusa's %s to an app token: no one-day token, no cookie session",
    async (path) => {
      const { req, sessions } = request({
        path,
        method: "POST",
        claims: appClaims(),
        session: { id: SESSION, user_id: "user_1" },
      })

      expect(await run(guardAppSession, req)).toMatchObject({
        passed: false,
        status: 401,
        message: "staff_app.route_closed",
      })
      expect(sessions.openSession).not.toHaveBeenCalled()
    }
  )

  it.each([
    ["opened before the password last changed", "password_changed"],
    ["whose login is gone", "identity_missing"],
  ])(
    "refuses a session %s even though it was never ended (PR #735 review O2)",
    async (_label, verdict) => {
      standing.mockResolvedValue(verdict)
      const opened = new Date("2026-12-11T10:00:00.000Z")
      const { req } = request({
        claims: appClaims(),
        session: {
          id: SESSION,
          user_id: "user_1",
          auth_identity_id: "authid_1",
          opened_at: opened,
        },
      })

      expect(await run(guardAppSession, req)).toMatchObject({
        passed: false,
        status: 401,
        message: "staff_app.session_ended",
      })
      expect(standing).toHaveBeenCalledWith(expect.anything(), {
        identityId: "authid_1",
        provedAt: Math.floor(opened.getTime() / 1000),
      })
    }
  )

  it("hands a failure to read the password's change to the error handler (fails closed)", async () => {
    const failure = new Error("database down")
    standing.mockRejectedValue(failure)
    const { req } = request({ claims: appClaims(), session: { id: SESSION, user_id: "user_1" } })

    const result = await run(guardAppSession, req)

    expect(result.passed).toBe(false)
    expect(result.next).toHaveBeenCalledWith(failure)
  })

  it("hands a failure to read the session to the error handler", async () => {
    const failure = new Error("database down")
    const { req } = request({
      claims: appClaims(),
      openSession: jest.fn().mockRejectedValue(failure),
    })

    const result = await run(guardAppSession, req)

    expect(result.next).toHaveBeenCalledWith(failure)
  })
})

describe("requireSignInToken: what opens an app session", () => {
  const now = () => Math.floor(Date.now() / 1000)

  it("takes Medusa's own sign-in token, ten minutes old at most", async () => {
    const { req } = request({ auth: { actor_type: "user", actor_id: "user_1", iat: now() - 590 } })

    expect((await run(requireSignInToken, req)).passed).toBe(true)
  })

  it.each([
    ["older than ten minutes", { actor_type: "user", actor_id: "user_1", iat: now() - 11 * 60 }],
    ["without its time", { actor_type: "user", actor_id: "user_1" }],
    ["a customer's", { actor_type: "customer", actor_id: "cus_1", iat: now() }],
    [
      "an app access token (a stolen one cannot start a family of its own)",
      { actor_type: "user", actor_id: "user_1", iat: now(), qt_app_session: SESSION },
    ],
  ])("refuses a token %s", async (_label, auth) => {
    const { req } = request({ auth })

    expect(await run(requireSignInToken, req)).toMatchObject({
      passed: false,
      status: 401,
      message: "staff_app.sign_in_required",
    })
  })
})

describe("requireAppToken: the sign-out takes the app's token only", () => {
  it("passes an app token, refuses a sign-in token", async () => {
    const app = request({ auth: appClaims() })
    const plain = request({ auth: { actor_type: "user", actor_id: "user_1" } })

    expect((await run(requireAppToken, app.req)).passed).toBe(true)
    expect(await run(requireAppToken, plain.req)).toMatchObject({ passed: false, status: 401 })
  })
})

describe("ending app sessions", () => {
  it("keeps the app session asking when the member ends the others or changes the password", async () => {
    runWorkflow.mockResolvedValue({ result: ["appses_2", "appses_3"] })
    const { req } = request({ auth: appClaims() })

    await expect(endOtherAppSessions(req, "user_1", "end_others")).resolves.toBe(2)
    expect(runWorkflow).toHaveBeenCalledWith({
      input: {
        user_id: "user_1",
        reason: "end_others",
        except: SESSION,
        only: null,
        facts: { request_id: "req_1", ip: "203.0.113.9", user_agent: "QT Panel" },
      },
    })
  })

  it("ends them all when the request comes from the panel (no app session to keep)", async () => {
    runWorkflow.mockResolvedValue({ result: ["appses_2"] })
    const { req } = request({ auth: { actor_type: "user", actor_id: "user_1" } })

    await endOtherAppSessions(req, "user_1", "password_change")

    expect(runWorkflow.mock.calls[0]?.[0]).toMatchObject({
      input: { reason: "password_change", except: null },
    })
  })

  it("logs a failure and answers none ended: the change itself was made", async () => {
    runWorkflow.mockRejectedValue(new Error("database down"))
    const { req } = request({})

    await expect(endAppSessions(req.scope, { userId: "user_1", reason: "logout" })).resolves.toBe(0)
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ event: "staff_app.session_end_failed" })
    )
  })

  it("throws a failure when strict: the change waiting on it does not happen", async () => {
    const failure = new Error("database down")
    runWorkflow.mockRejectedValue(failure)
    const { req } = request({})

    await expect(
      endAppSessions(req.scope, { userId: "user_2", reason: "mfa_reset", strict: true })
    ).rejects.toBe(failure)
  })

  it("counts open sessions, null when they cannot be read", async () => {
    const { req, sessions } = request({})
    await expect(openAppSessionCount(req.scope, "user_1")).resolves.toBe(2)

    sessions.openCount.mockRejectedValue(new Error("database down"))
    await expect(openAppSessionCount(req.scope, "user_1")).resolves.toBeNull()
  })
})

describe("endOtherAppSessionsBefore: one's own 2FA off (PR #735 review O1)", () => {
  it("ends the member's other app sessions before the change, strict, keeping the asking one", async () => {
    runWorkflow.mockResolvedValue({ result: ["appses_2"] })
    const { req } = request({ auth: appClaims() })

    const result = await run(
      endOtherAppSessionsBefore("mfa_disabled", () => true),
      req
    )

    expect(result.passed).toBe(true)
    expect(runWorkflow.mock.calls[0]?.[0]).toMatchObject({
      input: { user_id: "user_1", reason: "mfa_disabled", except: SESSION, only: null },
    })
  })

  it("ends nothing for a setup left half-way (no enabled factor)", async () => {
    const { req } = request({ auth: appClaims() })

    expect(
      (
        await run(
          endOtherAppSessionsBefore("mfa_disabled", () => false),
          req
        )
      ).passed
    ).toBe(true)
    expect(runWorkflow).not.toHaveBeenCalled()
  })

  it("stops the change when the sessions cannot be ended", async () => {
    const failure = new Error("database down")
    runWorkflow.mockRejectedValue(failure)
    const { req } = request({ auth: { actor_type: "user", actor_id: "user_1" } })

    const result = await run(
      endOtherAppSessionsBefore("mfa_disabled", () => true),
      req
    )

    expect(result.passed).toBe(false)
    expect(result.next).toHaveBeenCalledWith(failure)
  })
})

describe("keepRequestingAppSession: a password changed from the app (PR #735 review O2)", () => {
  it("moves the asking app session's opened_at, so the password check keeps it", async () => {
    runReopen.mockResolvedValue({ result: true })
    const { req } = request({ auth: appClaims() })

    await expect(keepRequestingAppSession(req, "user_1")).resolves.toBe(true)
    expect(runReopen).toHaveBeenCalledWith({ input: { id: SESSION, user_id: "user_1" } })
  })

  it("keeps nothing for a request from the panel", async () => {
    const { req } = request({ auth: { actor_type: "user", actor_id: "user_1" } })

    await expect(keepRequestingAppSession(req, "user_1")).resolves.toBe(false)
    expect(runReopen).not.toHaveBeenCalled()
  })
})
