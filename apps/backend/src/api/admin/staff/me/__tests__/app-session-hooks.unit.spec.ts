import { EventEmitter } from "node:events"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { notePasswordChange } from "../../../../http/password-change"
import { POST as changePassword } from "../password/route"
import { POST as endOthers } from "../sessions/end-others/route"
import { GET as countSessions } from "../sessions/route"

/**
 * Where a member's sign-in changes end their staff app sessions (adr/0094
 * Ek 2026-12-11 §3): "end other sessions" and a password change keep the
 * app session asking; a reset link ends them all. Leaving the team is
 * the removal workflow's first step (integration-tests/http/staff-app-session.spec.ts).
 */

const endOtherAppSessions = jest.fn()
const endAppSessions = jest.fn()
const openAppSessionCount = jest.fn()
const keepRequestingAppSession = jest.fn()
jest.mock("../../../../http/staff-app-session", () => ({
  keepRequestingAppSession: (...args: unknown[]) => keepRequestingAppSession(...args) as unknown,
  endOtherAppSessions: (...args: unknown[]) => endOtherAppSessions(...args) as unknown,
  endAppSessions: (...args: unknown[]) => endAppSessions(...args) as unknown,
  openAppSessionCount: (...args: unknown[]) => openAppSessionCount(...args) as unknown,
}))
const endOtherSessions = jest.fn()
const openSessionCount = jest.fn()
jest.mock("../../../../http/staff-sessions", () => ({
  endOtherSessions: (...args: unknown[]) => endOtherSessions(...args) as unknown,
  renewSession: () => Promise.resolve(),
  openSessionCount: (...args: unknown[]) => openSessionCount(...args) as unknown,
}))
const endReauthWindows = jest.fn()
jest.mock("../../../../http/reauth-window", () => ({
  endReauthWindows: (...args: unknown[]) => endReauthWindows(...args) as unknown,
}))
jest.mock("../../../../http/own-password", () => ({
  provedLoginOf: () => ({ auth_identity_id: "authid_1", email: "uye@example.com" }),
}))
jest.mock("../../../../../lib/staff/account", () => ({ sealForRequest: () => "sealed" }))
const passwordRun = jest.fn()
jest.mock("../../../../../workflows/staff/account", () => ({
  changeStaffPasswordWorkflow: () => ({ run: passwordRun }),
}))
const endAllWindows = jest.fn()
jest.mock("../../../../../lib/staff/reauth-window", () => ({
  reauthWindowStore: () => ({ endAll: endAllWindows }),
}))

function request(fields: { auth?: Record<string, unknown>; scope?: unknown } = {}) {
  return {
    auth_context: fields.auth ?? { actor_type: "user", actor_id: "user_1" },
    validatedBody: {},
    headers: {},
    scope: fields.scope ?? { resolve: () => undefined },
  } as unknown as MedusaRequest
}

function response() {
  let body: unknown
  const res = Object.assign(new EventEmitter(), {
    statusCode: 200,
    json(value: unknown) {
      body = value
      return res
    },
  })
  return { res: res as unknown as MedusaResponse & EventEmitter, body: () => body }
}

beforeEach(() => {
  jest.resetAllMocks()
  endOtherAppSessions.mockResolvedValue(1)
  keepRequestingAppSession.mockResolvedValue(true)
  endAppSessions.mockResolvedValue(2)
  endOtherSessions.mockResolvedValue(2)
  passwordRun.mockResolvedValue({ result: undefined })
  endReauthWindows.mockResolvedValue(undefined)
  endAllWindows.mockResolvedValue(undefined)
})

describe("the member's own changes", () => {
  it('ends the other panel and app sessions with "end other sessions", counting both', async () => {
    const req = request()
    const { res, body } = response()

    await endOthers(req as never, res)

    expect(endOtherAppSessions).toHaveBeenCalledWith(req, "user_1", "end_others")
    expect(body()).toEqual({ ended: 3 })
  })

  it("ends the other app sessions with a password change, after the change", async () => {
    const req = request()
    const { res, body } = response()

    await changePassword(req as never, res)

    expect(passwordRun).toHaveBeenCalled()
    expect(endReauthWindows).toHaveBeenCalledWith("user_1")
    expect(endOtherAppSessions).toHaveBeenCalledWith(req, "user_1", "password_change")
    expect(body()).toEqual({ changed: true, sessions_ended: 3 })
  })

  it("keeps the asking app session, then ends the other app sessions before the web steps (PR #735 review O2)", async () => {
    const order: string[] = []
    keepRequestingAppSession.mockImplementation(() => {
      order.push("keep")
      return Promise.resolve(true)
    })
    endOtherAppSessions.mockImplementation(() => {
      order.push("end_app")
      return Promise.resolve(1)
    })
    endReauthWindows.mockImplementation(() => {
      order.push("windows")
      return Promise.resolve()
    })
    endOtherSessions.mockImplementation(() => {
      order.push("web")
      return Promise.resolve(2)
    })
    const req = request()

    await changePassword(req as never, response().res)

    expect(keepRequestingAppSession).toHaveBeenCalledWith(req, "user_1")
    expect(order).toEqual(["keep", "end_app", "windows", "web"])
  })

  it("does not end app sessions when the password change fails", async () => {
    passwordRun.mockRejectedValue(new Error("weak password"))
    const { res } = response()

    await expect(changePassword(request() as never, res)).rejects.toThrow("weak password")
    expect(endOtherAppSessions).not.toHaveBeenCalled()
    expect(keepRequestingAppSession).not.toHaveBeenCalled()
  })

  it("counts app sessions among the open ones, and on their own", async () => {
    openSessionCount.mockResolvedValue(1)
    openAppSessionCount.mockResolvedValue(2)
    const { res, body } = response()

    await countSessions(request() as never, res)
    expect(body()).toEqual({ open: 3, app: 2 })

    openAppSessionCount.mockResolvedValue(null)
    await countSessions(request() as never, res)
    expect(body()).toEqual({ open: null, app: null })
  })
})

describe("a reset link's new password", () => {
  const flush = () => new Promise((resolve) => setImmediate(resolve))

  function resetRequest() {
    const auth = {
      listProviderIdentities: jest.fn().mockResolvedValue([{ auth_identity_id: "authid_1" }]),
      retrieveAuthIdentity: jest
        .fn()
        .mockResolvedValue({ id: "authid_1", app_metadata: { user_id: "user_1" } }),
      updateAuthIdentities: jest.fn().mockResolvedValue({}),
    }
    return request({
      auth: { actor_id: "uye@example.com" },
      scope: { resolve: (name: string) => (name === Modules.AUTH ? auth : undefined) },
    })
  }

  it("ends every app session of the member, none kept", async () => {
    const { res } = response()
    notePasswordChange(resetRequest(), res, jest.fn())

    res.emit("finish")
    for (let i = 0; i < 5; i += 1) {
      await flush()
    }

    expect(endAllWindows).toHaveBeenCalledWith("user_1")
    expect(endAppSessions).toHaveBeenCalledWith(expect.anything(), {
      userId: "user_1",
      reason: "password_change",
    })
  })

  it("ends nothing when Medusa refused the new password", async () => {
    const { res } = response()
    notePasswordChange(resetRequest(), res, jest.fn())

    res.statusCode = 401
    res.emit("finish")
    await flush()

    expect(endAppSessions).not.toHaveBeenCalled()
  })
})
