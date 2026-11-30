import { mailboxActionOf, mailboxPasswordRefused } from "../../admin/messaging/mailboxes/route"
import { MAILBOX_TIMEOUT_MS } from "../../../lib/control-plane/mailboxes"
import { newPasswordProblem } from "../password-policy"
import { EMAIL_FORWARDING_REFUSALS, MAILBOX_REFUSALS } from "@qticaret/types/control-plane"
import { SERVER_ERROR_MESSAGES_EN } from "../../../lib/errors/messages/en"
import { SERVER_ERROR_MESSAGES_TR } from "../../../lib/errors/messages/tr"
import { MAILBOX_ROUTES, mailboxNeedsReauth } from "../mailbox-routes"

describe("mailboxes' step-up (docs/27 M7)", () => {
  it.each(["enable", "disable", "create", "reset_password", "delete", "order"])(
    "asks for %s",
    (action) => {
      expect(mailboxNeedsReauth({ action })).toBe(true)
    }
  )

  it("does not ask to read the MX again", () => {
    expect(mailboxNeedsReauth({ action: "check" })).toBe(false)
  })

  it("does not ask for a body it cannot read (validation answers it)", () => {
    expect(mailboxNeedsReauth(undefined)).toBe(false)
    expect(mailboxNeedsReauth({ action: 1 })).toBe(false)
  })

  it("puts the step-up on the change, after its body is checked", () => {
    const change = MAILBOX_ROUTES.find((route) =>
      (route.methods as readonly string[]).includes("POST")
    )
    expect(change?.middlewares).toHaveLength(4)
  })
})

describe("a panel body as the contract's action", () => {
  it("names the session's staff member as the requester, never the body", () => {
    expect(mailboxActionOf({ action: "order", count: 2 }, "user_01ABC")).toEqual({
      action: "order",
      count: 2,
      requested_by: "user_01ABC",
    })
  })

  it("lets the platform make the password when none is typed", () => {
    expect(mailboxActionOf({ action: "create", local_part: "ahmet" }, "user_1")).toEqual({
      action: "create",
      local_part: "ahmet",
      name: "",
      password: null,
    })
    expect(mailboxActionOf({ action: "reset_password", mailbox_id: "mbx_1" }, "user_1")).toEqual({
      action: "reset_password",
      mailbox_id: "mbx_1",
      password: null,
    })
  })

  it("passes the plain actions alone", () => {
    expect(mailboxActionOf({ action: "check", local_part: "x" }, "user_1")).toEqual({
      action: "check",
    })
    expect(mailboxActionOf({ action: "delete", mailbox_id: "mbx_1" }, "user_1")).toEqual({
      action: "delete",
      mailbox_id: "mbx_1",
    })
  })
})

describe("every mailbox refusal in Turkish and English", () => {
  it.each([...Object.values(MAILBOX_REFUSALS), EMAIL_FORWARDING_REFUSALS.mailboxes_on])(
    "says $message",
    ({ message }) => {
      expect(SERVER_ERROR_MESSAGES_TR[message]).toEqual(expect.any(String))
      expect(SERVER_ERROR_MESSAGES_EN[message]).toEqual(expect.any(String))
    }
  )
})

describe("an owner's typed mailbox password (security review D2)", () => {
  // Built at run time: test values, no secret
  const strong = ["Kuzey", "Ruzgari", "7391"].join("-")
  const create = (password: string | null) =>
    ({ action: "create", local_part: "ahmet", name: "", password }) as const

  it("refuses a common one and one holding the mailbox's name, before it is signed", async () => {
    const offline = (password: string, email: string | null) => newPasswordProblem(password, email)
    expect(await mailboxPasswordRefused(create("password1234"), offline)).toBe(true)
    expect(await mailboxPasswordRefused(create("ahmet-Guclu-2026"), offline)).toBe(true)
    expect(await mailboxPasswordRefused(create(strong), offline)).toBe(false)
  })

  it("refuses one the breach list knows; asks nothing when the platform makes it", async () => {
    const check = jest.fn<Promise<string | null>, [string, string | null]>(() =>
      Promise.resolve("auth.password_breached")
    )
    expect(await mailboxPasswordRefused(create(strong), check)).toBe(true)
    expect(check).toHaveBeenCalledWith(strong, "ahmet@mailbox")
    check.mockClear()
    expect(await mailboxPasswordRefused(create(null), check)).toBe(false)
    expect(
      await mailboxPasswordRefused(
        { action: "reset_password", mailbox_id: "mbx_1", password: null },
        check
      )
    ).toBe(false)
    expect(await mailboxPasswordRefused({ action: "delete", mailbox_id: "mbx_1" }, check)).toBe(
      false
    )
    expect(check).not.toHaveBeenCalled()
  })

  it("waits 35 seconds for a change: two mail server calls of ten each (D4)", () => {
    expect(MAILBOX_TIMEOUT_MS).toBe(35_000)
  })
})
