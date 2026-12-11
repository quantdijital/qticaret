import { MESSAGING_MODULE } from "../../../../modules/messaging"
import { WEBHOOK_EVENTS_MODULE } from "../../../../modules/webhook-events"
import { applyResendReport } from "../resend-suppress"

type ClaimState = "new" | "retry" | "done" | "busy"

function scopeWith(state: ClaimState, options: { suppressFails?: boolean } = {}) {
  const events = {
    claim: jest.fn(() => Promise.resolve({ id: "whev_1", state, attempts: 1 })),
    markProcessed: jest.fn(() => Promise.resolve()),
    markFailed: jest.fn(() => Promise.resolve()),
  }
  const messaging = {
    // A malformed address is not a recipient: never listed
    recipientOf: jest.fn((_channel: string, address: string) => address.includes("@")),
    suppress: jest.fn(() =>
      options.suppressFails
        ? Promise.reject(new Error("db down"))
        : Promise.resolve({ id: "sup_1", created: true })
    ),
  }
  const scope = {
    resolve: (key: string): unknown =>
      key === WEBHOOK_EVENTS_MODULE ? events : key === MESSAGING_MODULE ? messaging : undefined,
  }
  return { scope, events, messaging }
}

const bounce = {
  eventId: "msg_1",
  eventType: "email.bounced",
  suppression: { reason: "bounce" as const, detail: "General" },
  recipients: ["a@example.com", "not-an-address"],
}

describe("applyResendReport (adr/0036)", () => {
  it("lists a hard bounce's addresses once, and records the event", async () => {
    const { scope, events, messaging } = scopeWith("new")

    expect(await applyResendReport(scope, bounce)).toBe("applied")
    expect(events.claim).toHaveBeenCalledWith("resend", "msg_1", { type: "email.bounced" })
    expect(messaging.suppress).toHaveBeenCalledTimes(1)
    expect(messaging.suppress).toHaveBeenCalledWith({
      channel: "email",
      address: "a@example.com",
      source: "resend",
      reason: "bounce",
      detail: "General",
    })
    expect(events.markProcessed).toHaveBeenCalledWith("whev_1", {
      type: "email.bounced",
      suppressed: true,
    })
  })

  it("records a report that lists nothing", async () => {
    const { scope, events, messaging } = scopeWith("new")

    await applyResendReport(scope, { ...bounce, eventType: "email.delivered", suppression: null })
    expect(messaging.suppress).not.toHaveBeenCalled()
    expect(events.markProcessed).toHaveBeenCalledWith("whev_1", {
      type: "email.delivered",
      suppressed: false,
    })
  })

  it("does nothing for an event already handled or being handled", async () => {
    for (const state of ["done", "busy"] as const) {
      const { scope, events, messaging } = scopeWith(state)
      expect(await applyResendReport(scope, bounce)).toBe("duplicate")
      expect(messaging.suppress).not.toHaveBeenCalled()
      expect(events.markProcessed).not.toHaveBeenCalled()
    }
  })

  it("marks a failure and throws, so the sender tries again", async () => {
    const { scope, events } = scopeWith("retry", { suppressFails: true })

    await expect(applyResendReport(scope, bounce)).rejects.toThrow("db down")
    expect(events.markFailed).toHaveBeenCalledWith("whev_1", "processing_failed")
    expect(events.markProcessed).not.toHaveBeenCalled()
  })
})
