import type { MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { POST as resetMfa } from "../route"

/**
 * The owner resets a member's 2FA (their phone lost): every staff app
 * session of theirs ends first, strict, so a token minted with the lost
 * phone's code reaches nothing more (security review of PR #735, O1).
 */

const endAppSessions = jest.fn()
jest.mock("../../../../../../http/staff-app-session", () => ({
  endAppSessions: (...args: unknown[]) => endAppSessions(...args) as unknown,
  requestFactsOf: () => ({ request_id: "req_1", ip: null, user_agent: null }),
}))
const endReauthWindows = jest.fn()
jest.mock("../../../../../../http/reauth-window", () => ({
  endReauthWindows: (...args: unknown[]) => endReauthWindows(...args) as unknown,
}))
jest.mock("../../../../../../http/mfa-notice", () => ({ tellMfaChanged: () => undefined }))
const resetRun = jest.fn()
jest.mock("../../../../../../../workflows/staff/mfa", () => ({
  resetStaffMfaWorkflow: () => ({ run: resetRun }),
}))

const order: string[] = []

function request(memberId = "user_2") {
  const users = {
    listUsers: jest.fn().mockResolvedValue([{ id: memberId, email: "uye@example.com" }]),
  }
  return {
    params: { id: memberId },
    auth_context: { actor_type: "user", actor_id: "user_owner" },
    headers: {},
    scope: { resolve: (key: string) => (key === Modules.USER ? users : undefined) },
  } as never
}

function response() {
  let body: unknown
  const res = {
    json(value: unknown) {
      body = value
      return res
    },
  }
  return { res: res as unknown as MedusaResponse, body: () => body }
}

beforeEach(() => {
  jest.resetAllMocks()
  order.length = 0
  endAppSessions.mockImplementation(() => {
    order.push("end_app")
    return Promise.resolve(2)
  })
  resetRun.mockImplementation(() => {
    order.push("reset")
    return Promise.resolve({ result: 1 })
  })
  endReauthWindows.mockResolvedValue(undefined)
})

describe("POST /admin/staff/members/:id/reset-mfa", () => {
  it("ends every app session of the member, strict, before the reset", async () => {
    const { res, body } = response()

    await resetMfa(request(), res)

    expect(endAppSessions).toHaveBeenCalledWith(expect.anything(), {
      userId: "user_2",
      reason: "mfa_reset",
      facts: { request_id: "req_1", ip: null, user_agent: null },
      strict: true,
    })
    expect(order).toEqual(["end_app", "reset"])
    expect(endReauthWindows).toHaveBeenCalledWith("user_2")
    expect(body()).toEqual({ id: "user_2", factors: 1 })
  })

  it("does not reset when the app sessions cannot be ended (the owner asks again)", async () => {
    endAppSessions.mockRejectedValue(new Error("database down"))

    await expect(resetMfa(request(), response().res)).rejects.toThrow("database down")
    expect(resetRun).not.toHaveBeenCalled()
  })

  it("refuses the owner's own reset before ending anything", async () => {
    await expect(resetMfa(request("user_owner"), response().res)).rejects.toThrow()
    expect(endAppSessions).not.toHaveBeenCalled()
  })
})
