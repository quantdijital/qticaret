import { getAuthContextFromJwtToken } from "@medusajs/framework/http"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { logger } from "../../../../lib/logging"
import { refreshHash, sessionOfRefreshToken } from "../../../../lib/staff/app-session/tokens"
import { fakeResponse } from "../../../http/__tests__/fakes"
import { POST as refresh } from "../../app-refresh/route"
import { DELETE as signOut, POST as openSession } from "../route"
import { AuthPostAppRefresh, AuthPostAppSession } from "../validators"

const openRun = jest.fn<Promise<unknown>, [{ input: Record<string, unknown> }]>()
const refreshRun = jest.fn<Promise<unknown>, [{ input: Record<string, unknown> }]>()
const endRun = jest.fn<Promise<unknown>, [{ input: Record<string, unknown> }]>()
jest.mock("../../../../workflows/staff-app-session", () => ({
  openStaffAppSessionWorkflow: () => ({ run: openRun }),
  refreshStaffAppSessionWorkflow: () => ({ run: refreshRun }),
  endStaffAppSessionsWorkflow: () => ({ run: endRun }),
}))
jest.mock("../../../http/audit/context", () => ({
  auditContext: () => ({ request_id: "req_1", ip: "203.0.113.9", user_agent: "QT Panel" }),
}))

// Throwaway value for these tests only
const JWT_SECRET = "test-only-jwt-secret-0123456789abcdef"
const SESSION = "appses_01JTESTSESSION0000000000"

const scope = {
  resolve: (name: string) =>
    name === ContainerRegistrationKeys.CONFIG_MODULE
      ? { projectConfig: { http: { jwtSecret: JWT_SECRET } } }
      : undefined,
}

function request(fields: { body?: unknown; auth?: Record<string, unknown> }) {
  return {
    path: "/auth/app-session",
    originalUrl: "/auth/app-session",
    method: "POST",
    headers: {},
    scope,
    validatedBody: fields.body ?? {},
    ...(fields.auth ? { auth_context: fields.auth } : {}),
  } as unknown as MedusaRequest
}

async function call(route: (req: never, res: MedusaResponse) => Promise<void>, req: MedusaRequest) {
  const response = fakeResponse()
  await route(req as never, response.res)
  return {
    status: response.status(),
    headers: response.headers,
    body: response.body() as Record<string, unknown>,
  }
}

const verified = (token: unknown) =>
  getAuthContextFromJwtToken(`Bearer ${String(token)}`, JWT_SECRET, ["bearer"], ["user"]) as Record<
    string,
    unknown
  > | null

beforeEach(() => {
  jest.spyOn(logger, "info").mockImplementation(() => undefined)
  jest.spyOn(logger, "warn").mockImplementation(() => undefined)
  for (const run of [openRun, refreshRun, endRun]) {
    run.mockReset()
  }
})

afterEach(() => {
  jest.restoreAllMocks()
})

describe("POST /auth/app-session (adr/0094 Ek 2026-12-11 §3)", () => {
  const signIn = {
    actor_type: "user",
    actor_id: "user_1",
    auth_identity_id: "authid_1",
    mfa_enabled: true,
    mfa_challenge_completed_at: "2026-12-11T10:00:00.000Z",
  }

  it("opens a session and answers a quarter-hour access token and a refresh token, uncached", async () => {
    openRun.mockResolvedValue({ result: "ok" })

    const { status, headers, body } = await call(
      openSession,
      request({ auth: signIn, body: { device_label: " iPhone 15 " } })
    )

    expect(status).toBe(201)
    expect(headers["cache-control"]).toBe("no-store")
    expect(body).toMatchObject({ token_type: "Bearer", expires_in: 900 })
    const sessionId = String(body["session_id"])
    expect(sessionId).toMatch(/^appses_/)
    expect(sessionOfRefreshToken(String(body["refresh_token"]))).toBe(sessionId)
    expect(verified(body["access_token"])).toMatchObject({
      actor_id: "user_1",
      auth_identity_id: "authid_1",
      mfa_enabled: true,
      mfa_challenge_completed_at: "2026-12-11T10:00:00.000Z",
      qt_app_session: sessionId,
    })
  })

  it("gives the workflow the refresh token's keyed hash, never the token", async () => {
    openRun.mockResolvedValue({ result: "ok" })

    const { body } = await call(openSession, request({ auth: signIn }))

    const input = openRun.mock.calls[0]?.[0].input as unknown as {
      session: Record<string, unknown>
    }
    expect(input.session).toMatchObject({
      user_id: "user_1",
      refresh_hash: refreshHash(String(body["refresh_token"])),
      mfa_enabled: true,
      mfa_completed_at: "2026-12-11T10:00:00.000Z",
    })
    expect(JSON.stringify(openRun.mock.calls)).not.toContain(String(body["refresh_token"]))
    // Thirty days from now
    const expires = Date.parse(String(input.session["expires_at"]))
    expect(expires - Date.now()).toBeGreaterThan(30 * 24 * 60 * 60 * 1000 - 5000)
  })

  it("takes a device label and nothing else", () => {
    expect(AuthPostAppSession.safeParse({ device_label: "Pixel 8" }).success).toBe(true)
    expect(AuthPostAppSession.safeParse({ user_id: "user_2" }).success).toBe(false)
  })
})

describe("POST /auth/app-refresh", () => {
  const rotated = {
    outcome: "rotated",
    session: {
      id: SESSION,
      user_id: "user_1",
      auth_identity_id: "authid_1",
      mfa_enabled: false,
      mfa_completed_at: null,
    },
  }
  const token = `qta1.${SESSION}.${"a".repeat(43)}`

  it("rotates: a new pair for the same session, the presented and new tokens as hashes", async () => {
    refreshRun.mockResolvedValue({ result: rotated })

    const { status, headers, body } = await call(
      refresh,
      request({ body: { refresh_token: token } })
    )

    expect(status).toBe(200)
    expect(headers["cache-control"]).toBe("no-store")
    const next = String(body["refresh_token"])
    expect(next).not.toBe(token)
    expect(sessionOfRefreshToken(next)).toBe(SESSION)
    expect(refreshRun.mock.calls[0]?.[0]).toMatchObject({
      input: {
        id: SESSION,
        presented_hash: refreshHash(token),
        next_hash: refreshHash(next),
        lifetime_ms: 30 * 24 * 60 * 60 * 1000,
      },
    })
    expect(verified(body["access_token"])).toMatchObject({ qt_app_session: SESSION })
  })

  it.each([
    ["a reused token (the family has ended)", { outcome: "reused", user_id: "user_1" }],
    ["an unknown, expired or ended one", { outcome: "invalid" }],
  ])("answers one and the same 401 for %s", async (_label, result) => {
    refreshRun.mockResolvedValue({ result })

    const { status, body } = await call(refresh, request({ body: { refresh_token: token } }))

    expect(status).toBe(401)
    expect(body).toMatchObject({ message: "staff_app.refresh_invalid" })
    expect(body).not.toHaveProperty("refresh_token")
  })

  it("refuses a token that is not one of ours without asking the database", async () => {
    const { status } = await call(refresh, request({ body: { refresh_token: "not-a-token" } }))

    expect(status).toBe(401)
    expect(refreshRun).not.toHaveBeenCalled()
  })

  it("takes the token in the body only, and nothing beside it", () => {
    expect(AuthPostAppRefresh.safeParse({ refresh_token: token }).success).toBe(true)
    expect(AuthPostAppRefresh.safeParse({}).success).toBe(false)
    expect(AuthPostAppRefresh.safeParse({ refresh_token: token, id: SESSION }).success).toBe(false)
  })
})

describe("DELETE /auth/app-session: the app signs out", () => {
  it("ends its own session only, as a logout", async () => {
    endRun.mockResolvedValue({ result: [SESSION] })

    const { body, headers } = await call(
      signOut,
      request({ auth: { actor_type: "user", actor_id: "user_1", qt_app_session: SESSION } })
    )

    expect(body).toEqual({ success: true })
    expect(headers["cache-control"]).toBe("no-store")
    expect(endRun).toHaveBeenCalledWith({
      input: expect.objectContaining({
        user_id: "user_1",
        reason: "logout",
        only: SESSION,
        except: null,
      }) as unknown,
    })
  })
})
