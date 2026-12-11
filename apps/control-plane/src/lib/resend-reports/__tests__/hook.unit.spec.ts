import { createHmac, randomBytes } from "node:crypto"
import type { ResendReportDocument } from "@qticaret/types/control-plane"
import { createSeenMessages } from "../../email-relay/sns-cache"
import type { ForwardOutcome } from "../forward"
import { handleResendHook } from "../hook"
import type { ReportTenant } from "../target"

const secret = `whsec_${randomBytes(24).toString("base64")}`
const NOW = new Date("2026-12-11T10:00:00Z")
const TENANT = "ten_01JCP0TEST0000000000000000"
const ADDRESS = "geri-donen@example.com"

function signed(body: unknown, options: { id?: string; key?: string; at?: Date } = {}) {
  const text = JSON.stringify(body)
  const id = options.id ?? `msg_${randomBytes(6).toString("hex")}`
  const timestamp = String(Math.floor((options.at ?? NOW).getTime() / 1000))
  const key = Buffer.from((options.key ?? secret).slice("whsec_".length), "base64")
  const signature = createHmac("sha256", key).update(`${id}.${timestamp}.${text}`).digest("base64")
  return { secret, id, timestamp, signature: `v1,${signature}`, body: text, now: NOW }
}

const bounce = (tags: Record<string, string> = { tenant_id: TENANT }) => ({
  type: "email.bounced",
  created_at: "2026-12-11T10:00:00Z",
  data: { to: [ADDRESS], bounce: { type: "Permanent", subType: "General" }, tags },
})

function setup(options: { tenant?: ReportTenant; forwarded?: ForwardOutcome } = {}): {
  deps: Parameters<typeof handleResendHook>[1]
  tenantOf: jest.Mock
  forward: jest.Mock<Promise<ForwardOutcome>, [{ apiBaseUrl: string }, ResendReportDocument]>
  logs: { level: string; event: string; fields: Record<string, string> }[]
} {
  const logs: { level: string; event: string; fields: Record<string, string> }[] = []
  const found: ReportTenant = {
    ok: true,
    tenantId: TENANT,
    apiBaseUrl: "http://s100001.tenants.internal:9000",
  }
  const tenantOf = jest.fn(() => Promise.resolve(options.tenant ?? found))
  const forward = jest.fn<Promise<ForwardOutcome>, [{ apiBaseUrl: string }, ResendReportDocument]>(
    () => Promise.resolve(options.forwarded ?? { outcome: "delivered" })
  )
  return {
    deps: {
      tenantOf,
      forward,
      seen: createSeenMessages(),
      log: (level, event, fields) => {
        logs.push({ level, event, fields })
      },
    },
    tenantOf,
    forward,
    logs,
  }
}

describe("handleResendHook (adr/0036 Ek 2026-12-11)", () => {
  it("hands a hard bounce to the shop its send was tagged with, once", async () => {
    const { deps, forward, logs } = setup()
    const input = signed(bounce())

    expect(await handleResendHook(input, deps)).toEqual({ status: 200 })
    expect(forward).toHaveBeenCalledTimes(1)
    expect(forward.mock.calls[0]?.[0]).toEqual({
      ok: true,
      tenantId: TENANT,
      apiBaseUrl: "http://s100001.tenants.internal:9000",
    })
    expect(forward.mock.calls[0]?.[1]).toEqual({
      version: 1,
      tenant_id: TENANT,
      event_id: input.id,
      event_type: "email.bounced",
      reason: "bounce",
      detail: "General",
      recipients: [ADDRESS],
      issued_at: Math.floor(NOW.getTime() / 1000),
    })
    // Resend's retry, or a replay within the five minutes: answered, not handed on again
    expect(await handleResendHook(input, deps)).toEqual({ status: 200 })
    expect(forward).toHaveBeenCalledTimes(1)
    // Logs name the shop and the type, never an address
    expect(JSON.stringify(logs)).not.toContain(ADDRESS)
    expect(logs).toEqual([
      {
        level: "info",
        event: "cp.resend_report_forwarded",
        fields: { tenant_id: TENANT, type: "email.bounced" },
      },
    ])
  })

  it("refuses a bad signature, another secret, an old one; reads nothing before", async () => {
    const { deps, tenantOf, forward } = setup()
    const good = signed(bounce())
    const cases = [
      { ...good, body: `${good.body} ` },
      signed(bounce(), { key: `whsec_${randomBytes(24).toString("base64")}` }),
      signed(bounce(), { at: new Date(NOW.getTime() - 6 * 60 * 1000) }),
      { ...good, signature: "" },
    ]
    for (const input of cases) {
      expect(await handleResendHook(input, deps)).toEqual({
        status: 401,
        message: "errors.refused",
      })
    }
    expect(tenantOf).not.toHaveBeenCalled()
    expect(forward).not.toHaveBeenCalled()
  })

  it("is off without its secret, and refuses a body that is not a report", async () => {
    const { deps } = setup()

    expect(await handleResendHook({ ...signed(bounce()), secret: undefined }, deps)).toEqual({
      status: 404,
      message: "errors.not_found",
    })
    expect(await handleResendHook(signed({ data: {} }), deps)).toEqual({
      status: 400,
      message: "errors.invalid_request",
    })
  })

  it("drops a report no shop acts on without looking a shop up", async () => {
    const { deps, tenantOf, forward } = setup()
    const delivered = {
      type: "email.delivered",
      data: { to: [ADDRESS], tags: { tenant_id: TENANT } },
    }
    const soft = {
      ...bounce(),
      data: { ...bounce().data, bounce: { type: "Transient", subType: "MailboxFull" } },
    }

    expect(await handleResendHook(signed(delivered), deps)).toEqual({ status: 200 })
    expect(await handleResendHook(signed(soft), deps)).toEqual({ status: 200 })
    expect(tenantOf).not.toHaveBeenCalled()
    expect(forward).not.toHaveBeenCalled()
  })

  it("answers 200 and logs the code when the report reaches no shop", async () => {
    const { deps, forward, logs } = setup({ tenant: { ok: false, reason: "tenant_unknown" } })

    expect(await handleResendHook(signed(bounce()), deps)).toEqual({ status: 200 })
    expect(forward).not.toHaveBeenCalled()
    expect(logs).toEqual([
      {
        level: "warn",
        event: "cp.resend_report_unrouted",
        fields: { reason: "tenant_unknown", type: "email.bounced" },
      },
    ])
  })

  it("answers 200 when the shop refuses it: trying again would get the same", async () => {
    const { deps, logs } = setup({ forwarded: { outcome: "refused", error: "http_403" } })

    expect(await handleResendHook(signed(bounce()), deps)).toEqual({ status: 200 })
    expect(logs[0]).toMatchObject({
      event: "cp.resend_report_refused",
      fields: { err: "http_403" },
    })
  })

  it("answers 503 when the shop could not take it, so Resend tries again", async () => {
    const { deps, forward, logs } = setup({ forwarded: { outcome: "failed", error: "timeout" } })
    const input = signed(bounce())

    expect(await handleResendHook(input, deps)).toEqual({
      status: 503,
      message: "errors.unavailable",
    })
    expect(logs[0]).toMatchObject({
      level: "warn",
      event: "cp.resend_report_failed",
      fields: { tenant_id: TENANT, err: "timeout" },
    })
    // Not remembered: Resend's retry is handed on again
    forward.mockResolvedValueOnce({ outcome: "delivered" })
    expect(await handleResendHook(input, deps)).toEqual({ status: 200 })
    expect(forward).toHaveBeenCalledTimes(2)
  })
})
