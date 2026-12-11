import type { MedusaRequest } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { STAFF_APP_HANDOFF, STAFF_APP_HANDOFF_TTL_MS } from "@qticaret/types/control-plane"
import { logger } from "../../../../../lib/logging"
import { handoffHash } from "../../../../../lib/staff/app-session/handoff"
import { fakeResponse } from "../../../../http/__tests__/fakes"
import { POST } from "../route"

const issueRun = jest.fn<Promise<unknown>, [{ input: Record<string, unknown> }]>()
jest.mock("../../../../../workflows/staff-app-session", () => ({
  issueStaffAppHandoffWorkflow: () => ({ run: issueRun }),
}))
const staffStanding = jest.fn()
jest.mock("../../../../http/staff-app-standing", () => ({
  staffStanding: (...args: unknown[]) => staffStanding(...args) as unknown,
}))
const mfaAvailable = jest.fn()
jest.mock("../../../../http/staff-guard", () => ({
  mfaAvailable: () => mfaAvailable() as unknown,
}))
jest.mock("../../../../http/staff-app-session", () => ({
  requestFactsOf: () => ({ request_id: "req_1", ip: "10.0.0.2", user_agent: null }),
}))

/**
 * The shop's half of the one-step sign-in (adr/0094 Ek 2026-12-11b): the
 * control plane's signed ask (its guard is control-plane-request's test)
 * answered with a handoff when the password is a team member's, and one
 * and the same 401 for anything else.
 */

const EMAIL = "member@example.com"
// Throwaway value for these tests only
const PASSWORD = "test-only-password-4f1c"

const STAFF = { id: "authid_1", app_metadata: { user_id: "user_1" } }
const CHALLENGE = {
  id: "mfach_1",
  auth_identity_id: "authid_1",
  methods: ["totp"],
  expires_at: new Date(),
}

function scope(answer: unknown, identities: unknown[] = [STAFF]) {
  const authenticate = jest.fn().mockResolvedValue(answer)
  const listAuthIdentities = jest.fn().mockResolvedValue(identities)
  return {
    authenticate,
    scope: {
      resolve: (key: string) => {
        if (key === Modules.AUTH) {
          return { authenticate, listAuthIdentities }
        }
        throw new Error(`unexpected ${key}`)
      },
    },
  }
}

async function call(answer: unknown, identities?: unknown[]) {
  const fake = scope(answer, identities)
  const req = {
    method: "POST",
    path: "/internal/control-plane/app-sign-in",
    originalUrl: "/internal/control-plane/app-sign-in",
    headers: {},
    scope: fake.scope,
    validatedBody: { email: EMAIL, password: PASSWORD },
  } as unknown as MedusaRequest<{ email: string; password: string }>
  const response = fakeResponse()
  await POST(req, response.res)
  return {
    authenticate: fake.authenticate,
    status: response.status(),
    headers: response.headers,
    body: response.body() as Record<string, unknown>,
  }
}

const logged: unknown[] = []

beforeEach(() => {
  logged.length = 0
  for (const level of ["info", "warn", "error"] as const) {
    jest.spyOn(logger, level).mockImplementation((...args: unknown[]) => {
      logged.push(args)
    })
  }
  issueRun.mockReset().mockResolvedValue({ result: "apphof_1" })
  staffStanding.mockReset().mockResolvedValue("ok")
  mfaAvailable.mockReset().mockReturnValue(true)
})

afterEach(() => {
  jest.restoreAllMocks()
})

const FAILED = { type: "unauthorized", message: "staff_app.sign_in_failed" }

describe("POST /internal/control-plane/app-sign-in", () => {
  it("checks the password as Medusa's emailpass does", async () => {
    const { authenticate } = await call({ success: true, authIdentity: STAFF })

    expect(authenticate).toHaveBeenCalledWith("emailpass", {
      body: { email: EMAIL, password: PASSWORD },
    })
  })

  it("answers a handoff for a team member's password, no 2FA, uncached", async () => {
    const { status, headers, body } = await call({ success: true, authIdentity: STAFF })

    expect(status).toBe(200)
    expect(headers["cache-control"]).toBe("no-store")
    expect(body).toEqual({
      handoff: expect.stringMatching(STAFF_APP_HANDOFF) as string,
      mfa_required: false,
    })
    const input = issueRun.mock.calls[0]?.[0].input as { handoff: Record<string, unknown> }
    expect(input.handoff).toMatchObject({
      id: expect.stringMatching(/^apphof_/) as string,
      handoff_hash: handoffHash(String(body["handoff"])),
      user_id: "user_1",
      auth_identity_id: "authid_1",
      mfa_challenge: null,
    })
    const ttl = Date.parse(String(input.handoff["expires_at"])) - Date.now()
    expect(ttl).toBeGreaterThan(STAFF_APP_HANDOFF_TTL_MS - 5000)
    expect(ttl).toBeLessThanOrEqual(STAFF_APP_HANDOFF_TTL_MS)
    // The workflow sees the handoff's keyed hash, never the handoff
    expect(JSON.stringify(issueRun.mock.calls)).not.toContain(String(body["handoff"]))
  })

  it("keeps the shop's 2FA challenge and says the app will be asked for the code", async () => {
    const { status, body } = await call({ success: true, mfaChallenge: CHALLENGE })

    expect(status).toBe(200)
    expect(body["mfa_required"]).toBe(true)
    const input = issueRun.mock.calls[0]?.[0].input as { handoff: Record<string, unknown> }
    expect(input.handoff["mfa_challenge"]).toEqual({ id: "mfach_1", methods: ["totp"] })
  })

  it("keeps the challenge when Medusa answers it beside the identity (2FA never skipped)", async () => {
    // Medusa 2.22's `applyMfaRequirement_`: `{ success: true, authIdentity, mfaChallenge }`
    const { status, body } = await call({
      success: true,
      authIdentity: STAFF,
      mfaChallenge: CHALLENGE,
    })

    expect(status).toBe(200)
    expect(body["mfa_required"]).toBe(true)
    const input = issueRun.mock.calls[0]?.[0].input as { handoff: Record<string, unknown> }
    expect(input.handoff).toMatchObject({
      auth_identity_id: "authid_1",
      mfa_challenge: { id: "mfach_1", methods: ["totp"] },
    })
  })

  it("asks no code where 2FA is off (a developer's machine)", async () => {
    mfaAvailable.mockReturnValue(false)

    const { body } = await call({ success: true, mfaChallenge: CHALLENGE })

    expect(body["mfa_required"]).toBe(false)
  })

  it("answers one and the same 401 for every miss, and issues nothing", async () => {
    const wrongPassword = await call({ success: false, error: "Invalid email or password" })
    const customerOnly = await call({
      success: true,
      authIdentity: { id: "authid_2", app_metadata: { customer_id: "cus_1" } },
    })
    const challengedCustomer = await call({ success: true, mfaChallenge: CHALLENGE }, [
      { id: "authid_1", app_metadata: {} },
    ])
    // A challenge beside a failure is no proof of the password (security review D3)
    const failedWithChallenge = await call({ success: false, mfaChallenge: CHALLENGE })
    staffStanding.mockResolvedValue("not_staff")
    const noRole = await call({ success: true, authIdentity: STAFF })

    for (const miss of [
      wrongPassword,
      customerOnly,
      challengedCustomer,
      failedWithChallenge,
      noRole,
    ]) {
      expect([miss.status, miss.body]).toEqual([401, expect.objectContaining(FAILED)])
      expect(miss.body["handoff"]).toBeUndefined()
    }
    expect(issueRun).not.toHaveBeenCalled()
  })

  it("checks the member's standing as of now", async () => {
    const before = Math.floor(Date.now() / 1000)

    await call({ success: true, authIdentity: STAFF })

    expect(staffStanding).toHaveBeenCalledWith(expect.anything(), {
      userId: "user_1",
      identityId: "authid_1",
      provedAt: expect.any(Number) as number,
    })
    const [[, { provedAt }]] = staffStanding.mock.calls as [[unknown, { provedAt: number }]]
    expect(provedAt).toBeGreaterThanOrEqual(before)
  })

  it("never logs the password nor the address", async () => {
    await call({ success: false })
    await call({ success: true, authIdentity: STAFF })

    const text = JSON.stringify(logged) + JSON.stringify(issueRun.mock.calls)
    expect(text).not.toContain(PASSWORD)
    expect(text).not.toContain(EMAIL)
  })
})
