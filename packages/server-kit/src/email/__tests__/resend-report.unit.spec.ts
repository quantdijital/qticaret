import {
  RESEND_TAGS,
  parseResendEvent,
  recipientsOf,
  resendEvent,
  resendTagOf,
  suppressionOf,
} from "../resend-report"

describe("Resend's reports (adr/0036)", () => {
  const event = (type: string, bounce?: Record<string, string>) =>
    resendEvent.parse({ type, data: { to: "a@example.com", ...(bounce ? { bounce } : {}) } })

  it("lists an address for a hard bounce or a complaint only", () => {
    expect(
      suppressionOf(event("email.bounced", { type: "Permanent", subType: "General" }))
    ).toEqual({ reason: "bounce", detail: "General" })
    expect(suppressionOf(event("email.bounced", { type: "Permanent" }))).toEqual({
      reason: "bounce",
      detail: "Permanent",
    })
    expect(
      suppressionOf(event("email.bounced", { type: "Transient", subType: "MailboxFull" }))
    ).toBeNull()
    expect(suppressionOf(event("email.complained"))).toEqual({
      reason: "complaint",
      detail: null,
    })
    expect(suppressionOf(event("email.delivered"))).toBeNull()
  })

  it("reads one recipient or several", () => {
    expect(recipientsOf(event("email.bounced"))).toEqual(["a@example.com"])
    expect(
      recipientsOf(resendEvent.parse({ type: "x", data: { to: ["a@example.com", "b@x.org"] } }))
    ).toEqual(["a@example.com", "b@x.org"])
    expect(recipientsOf(resendEvent.parse({ type: "x", data: {} }))).toEqual([])
  })

  it("parses a body or answers null, and reads the send's tags", () => {
    const parsed = parseResendEvent(
      JSON.stringify({
        type: "email.bounced",
        created_at: "2026-12-11T10:00:00Z",
        data: { to: ["a@example.com"], tags: { tenant_id: "ten_01ABC", tenant: "x_example" } },
      })
    )
    if (!parsed) {
      throw new Error("expected a report")
    }
    expect(resendTagOf(parsed, RESEND_TAGS.tenantId)).toBe("ten_01ABC")
    expect(resendTagOf(parsed, RESEND_TAGS.tenant)).toBe("x_example")
    expect(resendTagOf(parsed, "missing")).toBeUndefined()
    expect(parseResendEvent("{not json")).toBeNull()
    expect(parseResendEvent(JSON.stringify({ data: {} }))).toBeNull()
    expect(parseResendEvent(JSON.stringify({ type: "x", data: { to: 5 } }))).toBeNull()
  })
})
