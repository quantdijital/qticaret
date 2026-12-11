import type { MedusaRequest } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { logger } from "../../../../lib/logging"
import { handoffHash, newHandoff } from "../../../../lib/staff/app-session/handoff"
import { fakeResponse } from "../../../http/__tests__/fakes"
import { POST } from "../route"

const redeemRun = jest.fn<Promise<unknown>, [{ input: Record<string, unknown> }]>()
jest.mock("../../../../workflows/staff-app-session", () => ({
  redeemStaffAppHandoffWorkflow: () => ({ run: redeemRun }),
}))
jest.mock("../../../http/staff-app-session", () => ({
  requestFactsOf: () => ({ request_id: "req_1", ip: "203.0.113.9", user_agent: "QT Panel" }),
}))
const generate = jest.fn()
jest.mock("@medusajs/medusa/api/auth/utils/generate-jwt-token", () => ({
  generateJwtTokenWithChecks: (...args: unknown[]) => generate(...args) as unknown,
}))

/**
 * The app redeems the one-step sign-in's handoff (adr/0094 Ek
 * 2026-12-11b) for exactly Medusa's emailpass answer, once. The take
 * itself (once, unexpired, the member's standing) is the workflow's:
 * workflows/staff-app-session/__tests__/handoff-steps.unit.spec.ts.
 */

const IDENTITY = {
  id: "authid_1",
  app_metadata: { user_id: "user_1" },
  provider_identities: [{ provider: "emailpass" }],
}

function request(handoff: string) {
  const retrieveAuthIdentity = jest.fn().mockResolvedValue(IDENTITY)
  const req = {
    method: "POST",
    path: "/auth/app-handoff",
    originalUrl: "/auth/app-handoff",
    headers: {},
    scope: {
      resolve: (key: string) => {
        if (key === Modules.AUTH) {
          return { retrieveAuthIdentity }
        }
        throw new Error(`unexpected ${key}`)
      },
    },
    validatedBody: { handoff },
  } as unknown as MedusaRequest<{ handoff: string }>
  return { req, retrieveAuthIdentity }
}

async function call(handoff: string) {
  const { req, retrieveAuthIdentity } = request(handoff)
  const response = fakeResponse()
  await POST(req, response.res)
  return {
    req: req as unknown as { auth_context?: Record<string, unknown> },
    retrieveAuthIdentity,
    status: response.status(),
    headers: response.headers,
    body: response.body() as Record<string, unknown>,
  }
}

beforeEach(() => {
  jest.spyOn(logger, "info").mockImplementation(() => undefined)
  redeemRun.mockReset()
  generate.mockReset()
})

afterEach(() => {
  jest.restoreAllMocks()
})

describe("POST /auth/app-handoff", () => {
  it("redeems by the handoff's keyed hash, never the handoff", async () => {
    redeemRun.mockResolvedValue({ result: null })
    const handoff = newHandoff()

    await call(handoff)

    expect(redeemRun.mock.calls[0]?.[0].input).toMatchObject({ hash: handoffHash(handoff) })
    expect(JSON.stringify(redeemRun.mock.calls)).not.toContain(handoff)
  })

  it("answers one and the same 401 for a handoff unknown, used, expired or not standing", async () => {
    redeemRun.mockResolvedValue({ result: null })

    const { status, headers, body } = await call(newHandoff())

    expect(status).toBe(401)
    expect(headers["cache-control"]).toBe("no-store")
    expect(body).toMatchObject({ type: "unauthorized", message: "staff_app.handoff_invalid" })
    expect(generate).not.toHaveBeenCalled()
  })

  it("answers Medusa's sign-in token, as its emailpass route makes it", async () => {
    redeemRun.mockResolvedValue({
      result: { user_id: "user_1", auth_identity_id: "authid_1", mfa_challenge: null },
    })
    generate.mockResolvedValue({ token: "medusa.sign-in.token" })

    const { req, retrieveAuthIdentity, status, headers, body } = await call(newHandoff())

    expect(status).toBe(200)
    expect(headers["cache-control"]).toBe("no-store")
    expect(body).toEqual({ token: "medusa.sign-in.token" })
    expect(retrieveAuthIdentity).toHaveBeenCalledWith("authid_1", {
      relations: ["provider_identities"],
    })
    expect(generate).toHaveBeenCalledWith(expect.anything(), {
      authIdentity: IDENTITY,
      actorType: "user",
      authProvider: "emailpass",
    })
    expect(req.auth_context).toEqual({
      actor_id: "user_1",
      actor_type: "user",
      auth_identity_id: "authid_1",
      app_metadata: {},
      user_metadata: {},
    })
  })

  it("answers the shop's 2FA challenge the password opened, with its actorless token", async () => {
    const challenge = { id: "mfach_1", methods: ["totp"] }
    redeemRun.mockResolvedValue({
      result: { user_id: "user_1", auth_identity_id: "authid_1", mfa_challenge: challenge },
    })
    const medusa = { mfa_required: true, mfa_challenge: challenge, token: "actorless" }
    generate.mockResolvedValue(medusa)

    const { status, body } = await call(newHandoff())

    expect(status).toBe(200)
    expect(body).toEqual(medusa)
    expect(generate).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ mfaChallenge: challenge })
    )
  })
})
