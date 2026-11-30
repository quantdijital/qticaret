import { mailboxActionOf } from "../../admin/messaging/mailboxes/route"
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
    const change = MAILBOX_ROUTES.find((route) => route.methods.includes("POST"))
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
