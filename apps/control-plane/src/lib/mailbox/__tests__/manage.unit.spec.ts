import {
  MAILBOX_HARD_MAX,
  mailboxActionSchema,
  mailboxPasswordSchema,
} from "@qticaret/types/control-plane"
import type { MailboxAction } from "@qticaret/types/control-plane"
import { allowanceOf, planMailbox } from "../manage"
import type { MailboxState } from "../manage"
import { classifyMx, readMailboxMx } from "../mx"
import { GENERATED_LENGTH, generatePassword, passwordAcceptable } from "../password"

const DOMAIN = "magaza.example"

const state = (changes: Partial<MailboxState> = {}): MailboxState => ({
  domain: DOMAIN,
  senderReady: true,
  enabled: { id: "mbdom_1", domain: DOMAIN },
  forwardingOn: false,
  included: 3,
  extra: 0,
  accounts: [],
  pendingOrder: false,
  ...changes,
})

const accounts = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    id: `mbx_${String(index)}`,
    localPart: `kisi${String(index)}`,
    status: "active" as const,
  }))

const create = (localPart = "ayse"): MailboxAction => ({
  action: "create",
  local_part: localPart,
  name: "Ayşe",
  password: null,
})

describe("a mailbox change planned (docs/27 M7)", () => {
  it("turns mailboxes on only with a verified sender, and never beside forwarding", () => {
    const off = state({ enabled: null })
    expect(planMailbox(off, { action: "enable" }, { mx: "missing" })).toEqual({
      kind: "enable",
      domain: DOMAIN,
    })
    expect(
      planMailbox({ ...off, senderReady: false }, { action: "enable" }, { mx: "missing" })
    ).toEqual({ kind: "refused", reason: "sender_not_ready" })
    expect(
      planMailbox({ ...off, forwardingOn: true }, { action: "enable" }, { mx: "missing" })
    ).toEqual({ kind: "refused", reason: "forwarding_on" })
    // The MX still points at the forwarding (SES inbound): the owner turns that off first
    expect(planMailbox(off, { action: "enable" }, { mx: "forwarding" })).toEqual({
      kind: "refused",
      reason: "mx_forwarding",
    })
    // Another provider's MX (Google…): the owner's call; the card says what moves
    expect(planMailbox(off, { action: "enable" }, { mx: "other" }).kind).toBe("enable")
    expect(planMailbox(state(), { action: "enable" }, { mx: "ours" })).toEqual({ kind: "nothing" })
  })

  it("makes a mailbox while a place is free: the package's and the paid extras", () => {
    expect(planMailbox(state({ accounts: accounts(2) }), create(), { mx: null })).toMatchObject({
      kind: "create",
      localPart: "ayse",
      allowance: 3,
    })
    expect(planMailbox(state({ accounts: accounts(3) }), create(), { mx: null })).toEqual({
      kind: "refused",
      reason: "limit_reached",
    })
    expect(
      planMailbox(state({ accounts: accounts(3), extra: 1 }), create(), { mx: null }).kind
    ).toBe("create")
    expect(planMailbox(state({ included: 0 }), create(), { mx: null })).toEqual({
      kind: "refused",
      reason: "limit_reached",
    })
    expect(allowanceOf({ included: 1_000, extra: 1_000 })).toBe(MAILBOX_HARD_MAX)
    expect(allowanceOf({ included: -5, extra: 2 })).toBe(2)
  })

  it("refuses a taken or reserved address, and a mailbox while forwarding is on", () => {
    const one = state({ accounts: accounts(1) })
    expect(planMailbox(one, create("kisi0"), { mx: null })).toEqual({
      kind: "refused",
      reason: "taken",
    })
    for (const reserved of ["postmaster", "abuse", "yonlendirme"]) {
      expect(planMailbox(one, create(reserved), { mx: null })).toEqual({
        kind: "refused",
        reason: "reserved",
      })
    }
    expect(planMailbox(state({ forwardingOn: true }), create(), { mx: null })).toEqual({
      kind: "refused",
      reason: "forwarding_on",
    })
  })

  it("needs mailboxes on for every change but turning on and asking for more", () => {
    const off = state({ enabled: null })
    for (const action of [
      create(),
      { action: "check" },
      { action: "disable" },
      { action: "delete", mailbox_id: "mbx_0" },
      { action: "reset_password", mailbox_id: "mbx_0", password: null },
    ] as MailboxAction[]) {
      expect(planMailbox(off, action, { mx: null })).toEqual({
        kind: "refused",
        reason: "not_enabled",
      })
    }
    expect(
      planMailbox(off, { action: "order", count: 2, requested_by: "user_1" }, { mx: null })
    ).toEqual({ kind: "order", count: 2, requestedBy: "user_1" })
    expect(
      planMailbox(
        state({ pendingOrder: true }),
        { action: "order", count: 1, requested_by: null },
        { mx: null }
      )
    ).toEqual({ kind: "refused", reason: "order_pending" })
  })

  it("turns off only with no mailbox left; finds a mailbox by id, never one still being made", () => {
    expect(
      planMailbox(state({ accounts: accounts(1) }), { action: "disable" }, { mx: null })
    ).toEqual({ kind: "refused", reason: "not_empty" })
    expect(planMailbox(state(), { action: "disable" }, { mx: null }).kind).toBe("disable")
    const making = state({ accounts: [{ id: "mbx_9", localPart: "yeni", status: "creating" }] })
    expect(
      planMailbox(
        making,
        { action: "reset_password", mailbox_id: "mbx_9", password: null },
        {
          mx: null,
        }
      )
    ).toEqual({ kind: "refused", reason: "not_found" })
    expect(planMailbox(making, { action: "delete", mailbox_id: "mbx_9" }, { mx: null })).toEqual({
      kind: "delete",
      accountId: "mbx_9",
      address: `yeni@${DOMAIN}`,
    })
  })

  it("never resets a failed make's leftover; the owner may delete it (review O1)", () => {
    const left = state({ accounts: [{ id: "mbx_8", localPart: "yarim", status: "orphan" }] })
    const reset = { action: "reset_password", mailbox_id: "mbx_8", password: null } as const
    expect(planMailbox(left, reset, { mx: null })).toEqual({ kind: "refused", reason: "not_found" })
    expect(planMailbox(left, { action: "delete", mailbox_id: "mbx_8" }, { mx: null })).toEqual({
      kind: "delete",
      accountId: "mbx_8",
      address: `yarim@${DOMAIN}`,
    })
    // An orphan holds its place, and keeps the domain from being turned off
    expect(planMailbox(left, { action: "disable" }, { mx: null })).toEqual({
      kind: "refused",
      reason: "not_empty",
    })
  })
})

describe("the mailbox contract's limits (docs/27 M7)", () => {
  it("takes a local part as an address part, strictly", () => {
    const parse = (body: unknown) => mailboxActionSchema.safeParse(body).success
    expect(parse(create("ayse.yilmaz"))).toBe(true)
    expect(parse(create("Ayse"))).toBe(false)
    expect(parse(create("a@b"))).toBe(false)
    expect(parse(create(".ayse"))).toBe(false)
    expect(parse({ ...create(), extra: 1 })).toBe(false)
    expect(parse({ ...create(), name: "Ayşe <x@y>" })).toBe(false)
    expect(parse({ action: "order", count: 11, requested_by: null })).toBe(false)
  })

  it("asks a typed password to be long, with a letter and a digit, printable", () => {
    expect(mailboxPasswordSchema.safeParse("Gizli-Parola-2026").success).toBe(true)
    expect(mailboxPasswordSchema.safeParse("kisa1").success).toBe(false)
    expect(mailboxPasswordSchema.safeParse("sadeceharflerburada").success).toBe(false)
    expect(mailboxPasswordSchema.safeParse("bosluklu parola 2026").success).toBe(false)
  })

  it("makes strong passwords that pass the same rule, each different", () => {
    const made = new Set(Array.from({ length: 50 }, generatePassword))
    expect(made.size).toBe(50)
    for (const password of made) {
      expect(password).toHaveLength(GENERATED_LENGTH)
      expect(passwordAcceptable(password)).toBe(true)
      expect(password).not.toMatch(/[0O1lI]/)
    }
  })
})

describe("the domain's MX for mailboxes (docs/27 M7)", () => {
  const ours = ["mx.posta.test"]

  it("tells ours, the forwarding's, another provider's and none apart", () => {
    expect(classifyMx(["MX.posta.test."], ours)).toBe("ours")
    expect(classifyMx(["inbound-smtp.eu-central-1.amazonaws.com"], ours)).toBe("forwarding")
    expect(classifyMx(["mx.posta.test", "inbound-smtp.eu-west-1.amazonaws.com"], ours)).toBe(
      "forwarding"
    )
    expect(classifyMx(["aspmx.l.google.com", "mx.posta.test"], ours)).toBe("other")
    expect(classifyMx([], ours)).toBe("missing")
  })

  it("answers missing for no record and unknown when DNS fails", async () => {
    const noData = () => Promise.reject(Object.assign(new Error("x"), { code: "ENODATA" }))
    const timeout = () => Promise.reject(Object.assign(new Error("x"), { code: "ETIMEOUT" }))
    expect(await readMailboxMx(DOMAIN, ours, noData)).toBe("missing")
    expect(await readMailboxMx(DOMAIN, ours, timeout)).toBe("unknown")
    expect(await readMailboxMx(DOMAIN, ours, () => Promise.resolve(["mx.posta.test"]))).toBe("ours")
  })
})
