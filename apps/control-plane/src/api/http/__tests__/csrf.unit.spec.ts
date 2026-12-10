import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sessionCookie } from "../../../lib/session-cookie"
import { csrfProtection } from "../csrf"

const SESSION_COOKIE = sessionCookie()

jest.mock("../../../lib/env", () => ({
  parseEnv: () => ({ ADMIN_CORS: "http://localhost:5174", AUTH_CORS: "http://localhost:5174" }),
}))

const logger = { info: jest.fn(), error: jest.fn(), warn: jest.fn() }

function request(headers: Record<string, string>, url = "/admin/cp/me") {
  return {
    originalUrl: url,
    method: "POST",
    headers: { "content-type": "application/json", "content-length": "2", ...headers },
    requestId: undefined,
    scope: { resolve: () => logger },
  } as unknown as MedusaRequest
}

function run(req: MedusaRequest) {
  const state: { status?: number } = {}
  const res = {
    headersSent: false,
    setHeader: jest.fn(),
    removeHeader: jest.fn(),
    status(code: number) {
      state.status = code
      return res
    },
    json: () => res,
  }
  const next = jest.fn()
  csrfProtection(req, res as unknown as MedusaResponse, next)
  return { state, next }
}

describe("csrfProtection and the staff session cookie (Ek C6)", () => {
  it("names the control plane's own cookie, not Medusa's default", () => {
    expect(SESSION_COOKIE).not.toBe("connect.sid")
  })

  it("is __Host- prefixed once deployed (adr/0091 Ek 2026-12-02), plain on a local http setup", () => {
    expect(sessionCookie({ NODE_ENV: "test" })).toBe("qt_cp.sid")
    expect(sessionCookie({ NODE_ENV: "development" })).toBe("qt_cp.sid")
    expect(sessionCookie({ NODE_ENV: "production" })).toBe("__Host-qt_cp.sid")
    expect(sessionCookie({ NODE_ENV: "staging" })).toBe("__Host-qt_cp.sid")
  })

  it("refuses a cookie mutation from another origin", () => {
    const result = run(
      request({ cookie: `${SESSION_COOKIE}=s%3Aabc`, origin: "https://evil.test" })
    )

    expect(result.next).not.toHaveBeenCalled()
    expect(result.state.status).toBe(403)
  })

  it("takes a cookie mutation from the panel's origin", () => {
    const result = run(
      request({ cookie: `${SESSION_COOKIE}=s%3Aabc`, origin: "http://localhost:5174" })
    )

    expect(result.next).toHaveBeenCalled()
  })

  it("checks the __Host- cookie once deployed, as Medusa then reads only that one", () => {
    const before = process.env["NODE_ENV"]
    process.env["NODE_ENV"] = "production"
    try {
      const result = run(
        request({ cookie: "__Host-qt_cp.sid=s%3Aabc", origin: "https://evil.test" })
      )
      expect(result.state.status).toBe(403)
    } finally {
      process.env["NODE_ENV"] = before
    }
  })

  it("takes a logo's bytes on its own upload paths only, from the panel's origin only", () => {
    const cookie = `${SESSION_COOKIE}=s%3Aabc`
    const panel = "http://localhost:5174"
    const image = (url: string, origin = panel, type = "image/png") =>
      run(request({ cookie, origin, "content-type": type }, url))

    for (const kind of ["logo_light", "logo_dark", "favicon"]) {
      expect(image(`/admin/cp/appearance/uploads/${kind}`).next).toHaveBeenCalled()
    }
    expect(
      image("/admin/cp/appearance/uploads/favicon", panel, "application/octet-stream").next
    ).toHaveBeenCalled()
    // Another place, another route, a form's type or another origin: refused
    for (const refused of [
      image("/admin/cp/appearance/uploads/banner"),
      image("/admin/cp/appearance"),
      image("/admin/cp/appearance/uploads/logo_light", panel, "text/plain"),
      image("/admin/cp/appearance/uploads/logo_light", panel, "multipart/form-data"),
      image("/admin/cp/appearance/uploads/logo_light", "https://evil.test"),
    ]) {
      expect(refused.next).not.toHaveBeenCalled()
      expect(refused.state.status).toBe(403)
    }
  })

  it("leaves a request with only another app's cookie alone: no session of ours rides on it", () => {
    const result = run(request({ cookie: "connect.sid=s%3Aabc", origin: "https://evil.test" }))

    expect(result.next).toHaveBeenCalled()
  })
})
