import type { MedusaRequest } from "@medusajs/framework/http"
import { closeStaffTokenRefresh } from "../staff-token-refresh"
import { fakeRequest, fakeResponse } from "./fakes"

// Security headers read the environment; they are not what is tested here
jest.mock("../security-headers", () => ({ applySecurityHeaders: () => undefined }))

const bearer = (claims: Record<string, unknown>) =>
  `Bearer x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.sig`

function run(authorization?: string) {
  const req = {
    ...fakeRequest({ path: "/auth/token/refresh", method: "POST" }),
    headers: authorization ? { authorization } : {},
  } as unknown as MedusaRequest
  const response = fakeResponse()
  const next = jest.fn()
  closeStaffTokenRefresh(req, response.res, next)
  return {
    passed: next.mock.calls.length === 1,
    status: response.status(),
    message: (response.body() as { message?: string } | undefined)?.message,
  }
}

describe("closeStaffTokenRefresh (adr/0094 Ek §7.1)", () => {
  it("refuses a staff bearer: no fresh one-day token from a stolen one", () => {
    expect(run(bearer({ actor_type: "user", actor_id: "user_1" }))).toEqual({
      passed: false,
      status: 401,
      message: "staff.token_refresh_closed",
    })
  })

  it("refuses a staff bearer not yet tied to a member too", () => {
    expect(run(bearer({ actor_type: "user", actor_id: "" })).status).toBe(401)
  })

  it("lets a customer's token through: the storefront renews it there", () => {
    expect(run(bearer({ actor_type: "customer", actor_id: "cus_1" })).passed).toBe(true)
  })

  it("leaves a request without a readable bearer to Medusa", () => {
    expect(run().passed).toBe(true)
    expect(run("Bearer not-a-jwt").passed).toBe(true)
  })
})
