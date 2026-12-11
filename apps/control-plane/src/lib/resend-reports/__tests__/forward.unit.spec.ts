import { resendEvent } from "@qticaret/server-kit"
import { forwardResendReport, reportContent, reportDocument } from "../forward"
import type { Fetch } from "../forward"
import { signWithActiveKey } from "../../vault/signing"

jest.mock("../../vault/signing", () => ({
  signWithActiveKey: jest.fn(() => Promise.resolve({ kid: "0123456789abcdef", signature: "s" })),
}))

const TENANT = "ten_01JCP0TEST0000000000000000"
const NOW = new Date("2026-12-11T10:00:00Z")
const policy = { local: false, hosts: [{ host: ".tenants.internal", port: null }] }
const target = { apiBaseUrl: "http://s100001.tenants.internal:9000" }

const bounced = resendEvent.parse({
  type: "email.bounced",
  data: {
    to: ["a@example.com", "not-an-address"],
    bounce: { type: "Permanent", subType: "General" },
  },
})
const content = reportContent(bounced)
if (!content) {
  throw new Error("expected a hard bounce to travel")
}
const document = reportDocument(content, { tenantId: TENANT, eventId: "msg_1", now: NOW })

describe("reportContent", () => {
  it("carries a hard bounce's or a complaint's addresses only", () => {
    expect(content).toEqual({
      event_type: "email.bounced",
      reason: "bounce",
      detail: "General",
      recipients: ["a@example.com"],
    })
    const complaint = resendEvent.parse({ type: "email.complained", data: { to: "b@example.com" } })
    expect(reportContent(complaint)).toMatchObject({ reason: "complaint", detail: null })
    expect(reportContent(resendEvent.parse({ type: "email.delivered", data: {} }))).toBeNull()
    expect(
      reportContent(resendEvent.parse({ type: "email.complained", data: { to: "nobody" } }))
    ).toBeNull()
  })
})

describe("forwardResendReport (adr/0036 Ek 2026-12-11)", () => {
  const answering = (status: number) =>
    jest.fn<ReturnType<Fetch>, Parameters<Fetch>>(() =>
      Promise.resolve(new Response(null, { status }))
    )

  it("pushes the signed document to the shop's internal route", async () => {
    const fetch = answering(200)

    expect(
      await forwardResendReport({ resolve: jest.fn() }, target, document, { fetch, policy })
    ).toEqual({
      outcome: "delivered",
    })
    expect(signWithActiveKey).toHaveBeenCalledWith(expect.anything(), "resend_report", document)
    const [url, init] = fetch.mock.calls[0] ?? []
    expect(url).toBe("http://s100001.tenants.internal:9000/hooks/control-plane/resend-report")
    expect(init).toMatchObject({ method: "POST", redirect: "manual" })
    expect(typeof init?.body).toBe("string")
    expect(JSON.parse(init?.body as string)).toEqual({
      document,
      kid: "0123456789abcdef",
      signature: "s",
    })
  })

  it("tells a refusal from a failure worth trying again", async () => {
    const outcome = (status: number) =>
      forwardResendReport({ resolve: jest.fn() }, target, document, {
        fetch: answering(status),
        policy,
      })

    expect(await outcome(403)).toEqual({ outcome: "refused", error: "http_403" })
    expect(await outcome(404)).toEqual({ outcome: "refused", error: "http_404" })
    expect(await outcome(302)).toEqual({ outcome: "refused", error: "http_302" })
    expect(await outcome(500)).toEqual({ outcome: "failed", error: "http_500" })
    expect(await outcome(429)).toEqual({ outcome: "failed", error: "http_429" })
    const unreachable = jest.fn<ReturnType<Fetch>, Parameters<Fetch>>(() =>
      Promise.reject(new TypeError("fetch failed"))
    )
    expect(
      await forwardResendReport({ resolve: jest.fn() }, target, document, {
        fetch: unreachable,
        policy,
      })
    ).toEqual({ outcome: "failed", error: "unreachable" })
  })

  it("never pushes outside the platform's network, nor unsigned", async () => {
    const fetch = answering(200)

    expect(
      await forwardResendReport(
        { resolve: jest.fn() },
        { apiBaseUrl: "http://169.254.169.254" },
        document,
        { fetch, policy }
      )
    ).toEqual({ outcome: "refused", error: "target_not_allowed" })
    jest.mocked(signWithActiveKey).mockRejectedValueOnce(new Error("cp.signing_no_key"))
    expect(
      await forwardResendReport({ resolve: jest.fn() }, target, document, { fetch, policy })
    ).toEqual({
      outcome: "failed",
      error: "signing_failed",
    })
    expect(fetch).not.toHaveBeenCalled()
  })
})
