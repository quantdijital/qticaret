import { MESSAGING_ROUTES, forwardingNeedsReauth } from "../messaging-routes"

describe("forwarding's step-up (docs/27 M6, review O6)", () => {
  it.each(["set", "add_target", "verify_target", "add_route"])("asks for %s", (action) => {
    expect(forwardingNeedsReauth({ action })).toBe(true)
  })

  it.each(["resend_code", "remove_target", "remove_route"])("does not ask for %s", (action) => {
    expect(forwardingNeedsReauth({ action })).toBe(false)
  })

  it("does not ask for a body it cannot read (validation answers it)", () => {
    expect(forwardingNeedsReauth(undefined)).toBe(false)
    expect(forwardingNeedsReauth({ action: 1 })).toBe(false)
  })

  it("puts the step-up on the change, after its body is checked", () => {
    const change = MESSAGING_ROUTES.find(
      (route) =>
        route.matcher === "/admin/messaging/email-forwarding" &&
        (route.methods as readonly string[] | undefined)?.includes("POST")
    )
    expect(change?.middlewares).toHaveLength(4)
  })
})
