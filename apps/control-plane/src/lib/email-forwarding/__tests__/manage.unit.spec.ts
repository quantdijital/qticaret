import { EMAIL_FORWARD_MAX_ROUTES, EMAIL_FORWARD_MAX_TARGETS } from "@qticaret/types/control-plane"
import type { EmailForwardMxState, EmailForwardingAction } from "@qticaret/types/control-plane"
import { planForwarding } from "../manage"
import type { ForwardingState, PlanContext, TargetState } from "../manage"
import { inboundMxRecord, readMxState } from "../mx"
import { maskAddress } from "../codes"

const NOW = new Date("2026-11-30T10:00:00Z")

const target = (over: Partial<TargetState> = {}): TargetState => ({
  id: "emfwt_1",
  status: "verified",
  addressHash: "hash:owner@gmail.example",
  codeHash: null,
  codeExpiresAt: null,
  codeSentAt: null,
  codeAttempts: 0,
  ...over,
})

const state = (over: Partial<ForwardingState> = {}): ForwardingState => ({
  domain: "shop.example",
  senderVerified: true,
  mailboxesOn: false,
  enabled: false,
  catchAllTargetId: null,
  targets: [target()],
  routes: [],
  ...over,
})

const context = (mx: EmailForwardMxState | null = null): PlanContext => ({
  now: NOW,
  mx,
  hashAddress: (address) => `hash:${address}`,
})

const plan = (
  s: ForwardingState,
  action: EmailForwardingAction,
  mx: EmailForwardMxState | null = null
) => planForwarding(s, action, context(mx))

describe("turning forwarding on", () => {
  const on = { action: "set", enabled: true, catch_all_target_id: null } as const

  it("is refused while the domain's mail goes to another provider", () => {
    expect(plan(state(), on, "other")).toEqual({ kind: "refused", reason: "mx_other" })
  })

  it("is refused until the MX record is added, or when DNS did not answer", () => {
    expect(plan(state(), on, "missing")).toEqual({ kind: "refused", reason: "mx_missing" })
    expect(plan(state(), on, "unknown")).toEqual({ kind: "refused", reason: "unavailable" })
  })

  it("needs the shop's verified sender (DKIM)", () => {
    expect(plan(state({ senderVerified: false }), on, "ours")).toEqual({
      kind: "refused",
      reason: "sender_not_ready",
    })
  })

  it("is refused while the shop's mailboxes are on (docs/27 M7), whatever the MX", () => {
    expect(plan(state({ mailboxesOn: true }), on, "ours")).toEqual({
      kind: "refused",
      reason: "mailboxes_on",
    })
    // Turning it off is always allowed
    expect(
      plan(state({ mailboxesOn: true, enabled: true }), {
        action: "set",
        enabled: false,
        catch_all_target_id: null,
      })
    ).toMatchObject({ kind: "set", enabled: false })
  })

  it("goes when the MX is ours; turning off needs no MX", () => {
    expect(plan(state(), on, "ours")).toEqual({
      kind: "set",
      enabled: true,
      catchAllTargetId: null,
    })
    expect(plan(state(), { action: "set", enabled: false, catch_all_target_id: null })).toEqual({
      kind: "set",
      enabled: false,
      catchAllTargetId: null,
    })
  })

  it("takes a catch-all only to a verified target", () => {
    const pending = state({ targets: [target({ id: "emfwt_p", status: "pending" })] })
    expect(plan(pending, { ...on, catch_all_target_id: "emfwt_p" }, "ours")).toEqual({
      kind: "refused",
      reason: "target_unverified",
    })
    expect(plan(state(), { ...on, catch_all_target_id: "emfwt_x" }, "ours")).toEqual({
      kind: "refused",
      reason: "not_found",
    })
  })
})

describe("targets", () => {
  it("refuses a target on the shop's own domain or a subdomain (loop)", () => {
    for (const address of ["satis@shop.example", "a@news.shop.example"]) {
      expect(plan(state(), { action: "add_target", address })).toEqual({
        kind: "refused",
        reason: "target_on_domain",
      })
    }
  })

  it("refuses a repeat and more than the limit; adds a new one lower-cased", () => {
    expect(plan(state(), { action: "add_target", address: "OWNER@gmail.example" })).toEqual({
      kind: "refused",
      reason: "target_exists",
    })
    const full = state({
      targets: Array.from({ length: EMAIL_FORWARD_MAX_TARGETS }, (_v, i) =>
        target({ id: `t${String(i)}`, addressHash: `h${String(i)}` })
      ),
    })
    expect(plan(full, { action: "add_target", address: "new@gmail.example" })).toEqual({
      kind: "refused",
      reason: "target_limit",
    })
    expect(plan(state(), { action: "add_target", address: "New@Gmail.example" })).toEqual({
      kind: "add_target",
      address: "new@gmail.example",
      addressHash: "hash:new@gmail.example",
    })
  })

  const pending = (over: Partial<TargetState> = {}) =>
    state({
      targets: [
        target({
          status: "pending",
          codeHash: "h",
          codeExpiresAt: new Date(NOW.getTime() + 1000),
          codeSentAt: new Date(NOW.getTime() - 120_000),
          ...over,
        }),
      ],
    })

  it("leaves the code to be compared once its attempt is taken (review O2)", () => {
    expect(
      plan(pending(), { action: "verify_target", target_id: "emfwt_1", code: "123456" })
    ).toEqual({
      kind: "check_code",
      targetId: "emfwt_1",
      addressHash: "hash:owner@gmail.example",
      code: "123456",
    })
  })

  it("refuses an expired code and a sixth attempt", () => {
    const verify = (s: ForwardingState) =>
      plan(s, { action: "verify_target", target_id: "emfwt_1", code: "123456" })
    expect(verify(pending({ codeExpiresAt: NOW }))).toEqual({
      kind: "refused",
      reason: "code_expired",
    })
    expect(verify(pending({ codeAttempts: 5 }))).toEqual({
      kind: "refused",
      reason: "code_attempts",
    })
  })

  it("sends the code again no sooner than a minute", () => {
    const resend = (s: ForwardingState) => plan(s, { action: "resend_code", target_id: "emfwt_1" })
    expect(resend(pending())).toEqual({
      kind: "send_code",
      targetId: "emfwt_1",
      addressHash: "hash:owner@gmail.example",
    })
    expect(resend(pending({ codeSentAt: new Date(NOW.getTime() - 10_000) }))).toEqual({
      kind: "refused",
      reason: "resend_wait",
    })
  })

  it("removing a target takes its routes and the catch-all with it", () => {
    const s = state({
      catchAllTargetId: "emfwt_1",
      routes: [
        { id: "r1", localPart: "info", targetId: "emfwt_1" },
        { id: "r2", localPart: "satis", targetId: "emfwt_2" },
      ],
    })
    expect(plan(s, { action: "remove_target", target_id: "emfwt_1" })).toEqual({
      kind: "remove_target",
      targetId: "emfwt_1",
      routeIds: ["r1"],
      clearCatchAll: true,
    })
  })
})

describe("routes", () => {
  it("reserves our own sending address", () => {
    expect(
      plan(state(), { action: "add_route", local_part: "yonlendirme", target_id: "emfwt_1" })
    ).toEqual({ kind: "refused", reason: "route_reserved" })
  })

  it("refuses a repeat, an unknown target and more than the limit", () => {
    const s = state({ routes: [{ id: "r1", localPart: "info", targetId: "emfwt_1" }] })
    expect(plan(s, { action: "add_route", local_part: "info", target_id: "emfwt_1" })).toEqual({
      kind: "refused",
      reason: "route_exists",
    })
    expect(plan(s, { action: "add_route", local_part: "satis", target_id: "nope" })).toEqual({
      kind: "refused",
      reason: "not_found",
    })
    const full = state({
      routes: Array.from({ length: EMAIL_FORWARD_MAX_ROUTES }, (_v, i) => ({
        id: `r${String(i)}`,
        localPart: `a${String(i)}`,
        targetId: "emfwt_1",
      })),
    })
    expect(plan(full, { action: "add_route", local_part: "satis", target_id: "emfwt_1" })).toEqual({
      kind: "refused",
      reason: "route_limit",
    })
  })
})

describe("readMxState", () => {
  const region = "eu-central-1"
  const resolver = (hosts: string[] | Error) => () =>
    hosts instanceof Error
      ? Promise.reject(hosts)
      : Promise.resolve(hosts.map((exchange) => ({ exchange, priority: 10 })))

  it("tells ours, another provider's, none and no answer apart", async () => {
    expect(
      await readMxState("s.example", region, resolver(["inbound-smtp.eu-central-1.amazonaws.com."]))
    ).toBe("ours")
    expect(await readMxState("s.example", region, resolver(["aspmx.l.google.com"]))).toBe("other")
    expect(
      await readMxState(
        "s.example",
        region,
        resolver(["inbound-smtp.eu-central-1.amazonaws.com", "mx.zoho.eu"])
      )
    ).toBe("other")
    expect(await readMxState("s.example", region, resolver([]))).toBe("missing")
    expect(
      await readMxState(
        "s.example",
        region,
        resolver(Object.assign(new Error("x"), { code: "ENODATA" }))
      )
    ).toBe("missing")
    expect(
      await readMxState(
        "s.example",
        region,
        resolver(Object.assign(new Error("x"), { code: "ESERVFAIL" }))
      )
    ).toBe("unknown")
  })

  it("gives the record to add in the DNS records' shape", () => {
    expect(inboundMxRecord("shop.example", region)).toEqual({
      type: "MX",
      name: "shop.example",
      value: "10 inbound-smtp.eu-central-1.amazonaws.com",
      purpose: "inbound_mx",
    })
  })
})

describe("maskAddress", () => {
  it("shows the first letter and the domain only", () => {
    expect(maskAddress("ornek@gmail.com")).toBe("o***@gmail.com")
    expect(maskAddress("bozuk")).toBe("***")
  })
})
