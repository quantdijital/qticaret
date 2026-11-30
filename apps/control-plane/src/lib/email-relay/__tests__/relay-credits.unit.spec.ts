import { EMAIL_MARKETING_TEMPLATES } from "@qticaret/types/control-plane"
import type { EmailRelayRequest } from "@qticaret/types/control-plane"
import type { EmailCharge } from "../../../modules/ai-credits/service-email"
import type { MessageClaim } from "../../../modules/email-sending/service"
import { relayEmail } from "../relay"
import type { RelayDeps, RelayStore } from "../relay"
import { createFakeSes } from "../ses-fake"
import type { FakeSes } from "../ses-fake"

const TENANT = "ten_01shop"
const NOW = new Date("2026-11-30T10:00:00Z")

/** A store with `credits` marketing credits, charges kept by key as the module keeps them. */
function creditStore(credits: number) {
  let left = credits
  const charges = new Map<string, "charged" | "released">()
  const claims = new Map<string, string | null>()
  const released: string[] = []
  const failed: string[] = []
  const uncertain = new Set<string>()
  const sending = new Set<string>()
  const store: RelayStore = {
    tenantStatusOf: () => Promise.resolve("active"),
    senderOf: () =>
      Promise.resolve({
        domain: "shop.com.tr",
        status: "verified",
        sesTenantName: "qt-shop",
        // Warmed up long ago: the warm-up is relay.unit.spec.ts's
        warmup: {
          startedAt: new Date("2026-01-01T00:00:00Z"),
          heldAt: null,
          override: null,
          sent: 1_000_000,
        },
      }),
    isSuppressed: () => Promise.resolve(false),
    claim: ({ key }): Promise<MessageClaim> => {
      if (claims.has(key)) {
        const id = claims.get(key)
        if (id) {
          return Promise.resolve({ kind: "sent", messageId: id })
        }
        return Promise.resolve(uncertain.has(key) ? { kind: "uncertain" } : { kind: "in_flight" })
      }
      claims.set(key, null)
      return Promise.resolve({ kind: "claimed", id: key })
    },
    countDay: () => Promise.resolve(claims.size),
    countMarketingDay: () => Promise.resolve(claims.size),
    markSending: (id) => {
      sending.add(id)
      return Promise.resolve()
    },
    markUncertain: (id) => {
      uncertain.add(id)
      return Promise.resolve()
    },
    noteWarmupSend: () => Promise.resolve(),
    settle: (id, messageId) => {
      claims.set(id, messageId)
      return Promise.resolve()
    },
    release: (id) => {
      claims.delete(id)
      released.push(id)
      return Promise.resolve()
    },
    fail: (id) => {
      failed.push(id)
      return Promise.resolve()
    },
    charge: (_tenant, key): Promise<EmailCharge> => {
      if (charges.get(key) === "charged") {
        return Promise.resolve({ kind: "already" })
      }
      if (left <= 0) {
        return Promise.resolve({ kind: "exhausted" })
      }
      left -= 1
      charges.set(key, "charged")
      return Promise.resolve({ kind: "charged", bucket: "plan" })
    },
    refund: (_tenant, key) => {
      if (charges.get(key) === "charged") {
        charges.set(key, "released")
        left += 1
      }
      return Promise.resolve()
    },
  }
  return { store, charges, released, failed, uncertain, sending, left: () => left }
}

const deps = (store: RelayStore, ses: FakeSes): RelayDeps => ({
  store,
  ses,
  account: {
    region: "eu-central-1",
    accountId: "123456789012",
    configurationSets: { transactional: "qt-tx", marketing: "qt-mk" },
  },
  dailyCap: 1000,
  hashAddress: (address) => `h:${address}`,
  now: NOW,
})

const message = (key: string, stream: EmailRelayRequest["stream"]): EmailRelayRequest => ({
  idempotency_key: key,
  stream,
  from: { email: "kampanya@news.shop.com.tr", name: "Shop" },
  to: "ayse@example.com",
  reply_to: null,
  subject: "Kış indirimi",
  html: "<p>İndirim</p>",
  text: "İndirim",
  template: stream === "marketing" ? "marketing_campaign" : "order_placed",
  list_unsubscribe: null,
})

describe("relay credits (docs/27 M2)", () => {
  it("takes one credit per marketing message", async () => {
    const ses = createFakeSes()
    const credits = creditStore(2)
    await relayEmail(deps(credits.store, ses), TENANT, message("c:1", "marketing"))
    await relayEmail(deps(credits.store, ses), TENANT, message("c:2", "marketing"))
    expect(ses.sent).toHaveLength(2)
    expect(credits.left()).toBe(0)
  })

  it("never takes twice for one key: a repeat answers the first send", async () => {
    const ses = createFakeSes()
    const credits = creditStore(5)
    const first = await relayEmail(deps(credits.store, ses), TENANT, message("c:1", "marketing"))
    const again = await relayEmail(deps(credits.store, ses), TENANT, message("c:1", "marketing"))
    expect(again).toEqual(first)
    expect(ses.sent).toHaveLength(1)
    expect(credits.left()).toBe(4)
  })

  it("refuses marketing with credits_exhausted when none is left, the claim given back", async () => {
    const ses = createFakeSes()
    const credits = creditStore(0)
    const result = await relayEmail(deps(credits.store, ses), TENANT, message("c:1", "marketing"))
    expect(result).toEqual({ kind: "refused", reason: "credits_exhausted" })
    expect(ses.sent).toHaveLength(0)
    expect(credits.released).toEqual(["c:1"])
  })

  it("sends transactional with no credit left, taking none", async () => {
    const ses = createFakeSes()
    const credits = creditStore(0)
    const result = await relayEmail(
      deps(credits.store, ses),
      TENANT,
      message("o:1", "transactional")
    )
    expect(result.kind).toBe("sent")
    expect(credits.charges.size).toBe(0)
  })

  it("gives the credit back when SES fails; the retry takes it once", async () => {
    const ses = createFakeSes()
    const credits = creditStore(1)
    ses.failNext("send", "MessageRejected", 400)
    const failed = await relayEmail(deps(credits.store, ses), TENANT, message("c:1", "marketing"))
    expect(failed).toEqual({ kind: "refused", reason: "unavailable" })
    expect(credits.left()).toBe(1)
    const retried = await relayEmail(deps(credits.store, ses), TENANT, message("c:1", "marketing"))
    expect(retried.kind).toBe("sent")
    expect(credits.left()).toBe(0)
  })

  it.each([
    ["a timeout (no answer)", "TimeoutError", undefined],
    ["a 5xx", "InternalServiceErrorException", 500],
    ["an answer with no message id", undefined, undefined],
  ])("keeps the credit and the claim after %s: SES may have taken it", async (_, name, status) => {
    const ses = createFakeSes()
    const credits = creditStore(2)
    const warned: string[] = []
    ses.failNext("send", name, status)
    const first = await relayEmail(
      { ...deps(credits.store, ses), warn: (event) => warned.push(event) },
      TENANT,
      message("c:1", "marketing")
    )
    // Final for the shop's outbox: marked uncertain, nothing given back or marked failed
    expect(first).toEqual({ kind: "refused", reason: "uncertain" })
    expect(credits.left()).toBe(1)
    expect(credits.released).toEqual([])
    expect(credits.failed).toEqual([])
    expect([...credits.uncertain]).toEqual(["c:1"])
    expect(warned).toEqual(["cp.email_relay_send_uncertain"])
    // The same key again: uncertain, no second send and no second charge
    const again = await relayEmail(deps(credits.store, ses), TENANT, message("c:1", "marketing"))
    expect(again).toEqual({ kind: "refused", reason: "uncertain" })
    expect(ses.sent).toHaveLength(0)
    expect(credits.left()).toBe(1)
  })

  it("keeps the claim of a transactional send whose fate is unknown", async () => {
    const ses = createFakeSes()
    const credits = creditStore(0)
    ses.failNext("send", "TimeoutError")
    await relayEmail(deps(credits.store, ses), TENANT, message("o:1", "transactional"))
    const again = await relayEmail(
      deps(credits.store, ses),
      TENANT,
      message("o:1", "transactional")
    )
    expect(again).toEqual({ kind: "refused", reason: "uncertain" })
    expect(credits.released).toEqual([])
  })

  it("answers unavailable, the claim in flight, when the uncertain mark cannot be kept", async () => {
    const ses = createFakeSes()
    const credits = creditStore(1)
    credits.store.markUncertain = () => Promise.reject(new Error("db down"))
    ses.failNext("send", "TimeoutError")
    const first = await relayEmail(deps(credits.store, ses), TENANT, message("c:1", "marketing"))
    expect(first).toEqual({ kind: "refused", reason: "unavailable" })
    const again = await relayEmail(deps(credits.store, ses), TENANT, message("c:1", "marketing"))
    expect(again).toEqual({ kind: "refused", reason: "in_flight" })
    expect(credits.released).toEqual([])
  })

  it("marks the claim handed to SES before the call (security review DÜŞÜK-2)", async () => {
    const ses = createFakeSes()
    const credits = creditStore(1)
    credits.store.markUncertain = () => Promise.reject(new Error("db down"))
    ses.failNext("send", "TimeoutError")
    await relayEmail(deps(credits.store, ses), TENANT, message("c:1", "marketing"))
    // Unmarked uncertain, it still carries `sending_at`: the module never lets it go as stale
    expect(credits.sending.has("c:1")).toBe(true)
  })

  it("sends nothing and gives all back when the hand-over mark cannot be kept", async () => {
    const ses = createFakeSes()
    const credits = creditStore(1)
    credits.store.markSending = () => Promise.reject(new Error("db down"))
    const result = await relayEmail(deps(credits.store, ses), TENANT, message("c:1", "marketing"))
    expect(result).toEqual({ kind: "refused", reason: "unavailable" })
    expect(ses.sent).toHaveLength(0)
    expect(credits.released).toEqual(["c:1"])
    expect(credits.left()).toBe(1)
  })

  it("sends an unknown template named transactional as marketing, its credit taken (DÜŞÜK-1)", async () => {
    const ses = createFakeSes()
    const credits = creditStore(1)
    const unknown = { ...message("x:1", "transactional"), template: "newsletter_digest" }
    expect((await relayEmail(deps(credits.store, ses), TENANT, unknown)).kind).toBe("sent")
    expect(credits.left()).toBe(0)
    expect(ses.sent[0]).toMatchObject({ configurationSet: "qt-mk" })
    // A known transactional template stays free
    const order = message("o:9", "transactional")
    expect((await relayEmail(deps(credits.store, ses), TENANT, order)).kind).toBe("sent")
    expect(ses.sent[1]).toMatchObject({ configurationSet: "qt-tx" })
  })

  it("answers unavailable and gives the claim back when the charge cannot be read", async () => {
    const ses = createFakeSes()
    const credits = creditStore(1)
    credits.store.charge = () => Promise.reject(new Error("db down"))
    const result = await relayEmail(deps(credits.store, ses), TENANT, message("c:1", "marketing"))
    expect(result).toEqual({ kind: "refused", reason: "unavailable" })
    expect(credits.released).toEqual(["c:1"])
    expect(ses.sent).toHaveLength(0)
  })

  it("keeps the credit and the claim when SES took the message but its record failed", async () => {
    const ses = createFakeSes()
    const credits = creditStore(1)
    credits.store.settle = () => Promise.reject(new Error("db down"))
    const warned: [string, Record<string, string>][] = []
    const result = await relayEmail(
      { ...deps(credits.store, ses), warn: (event, fields) => warned.push([event, fields]) },
      TENANT,
      message("c:1", "marketing")
    )
    expect(result.kind).toBe("sent")
    expect(credits.left()).toBe(0)
    expect(credits.released).toEqual([])
    expect(warned).toEqual([["cp.email_relay_sent_unrecorded", { tenant_id: TENANT }]])
    // Marked uncertain: the shop's retry gives up, never a second e-mail
    const again = await relayEmail(deps(credits.store, ses), TENANT, message("c:1", "marketing"))
    expect(again).toEqual({ kind: "refused", reason: "uncertain" })
    expect(ses.sent).toHaveLength(1)
  })

  it("logs a masked event when the refund after a failed send fails", async () => {
    const ses = createFakeSes()
    const credits = creditStore(1)
    credits.store.refund = () => Promise.reject(new Error("db down: ayse@example.com"))
    const warned: [string, Record<string, string>][] = []
    ses.failNext("send", "MessageRejected", 400)
    const result = await relayEmail(
      { ...deps(credits.store, ses), warn: (event, fields) => warned.push([event, fields]) },
      TENANT,
      message("c:1", "marketing")
    )
    expect(result).toEqual({ kind: "refused", reason: "unavailable" })
    // The claim stays, marked failed: the daily reconcile gives the credit back for certain
    expect(credits.released).toEqual([])
    expect(credits.failed).toEqual(["c:1"])
    expect(warned).toEqual([["cp.email_relay_refund_failed", { tenant_id: TENANT }]])
  })

  it("lets the claim go when marking it failed fails too", async () => {
    const ses = createFakeSes()
    const credits = creditStore(1)
    credits.store.refund = () => Promise.reject(new Error("db down"))
    credits.store.fail = () => Promise.reject(new Error("db down"))
    ses.failNext("send", "MessageRejected", 400)
    const result = await relayEmail(deps(credits.store, ses), TENANT, message("c:1", "marketing"))
    expect(result).toEqual({ kind: "refused", reason: "unavailable" })
    expect(credits.released).toEqual(["c:1"])
  })

  it("lets the claim go after a refused send whose credit came back", async () => {
    const ses = createFakeSes()
    const credits = creditStore(1)
    ses.failNext("send", "MessageRejected", 400)
    await relayEmail(deps(credits.store, ses), TENANT, message("c:1", "marketing"))
    expect(credits.released).toEqual(["c:1"])
    expect(credits.failed).toEqual([])
  })

  it("refuses a known marketing template on the transactional stream, taking nothing", async () => {
    for (const template of EMAIL_MARKETING_TEMPLATES) {
      const ses = createFakeSes()
      const credits = creditStore(1)
      const result = await relayEmail(deps(credits.store, ses), TENANT, {
        ...message("c:1", "transactional"),
        template,
      })
      expect(result).toEqual({ kind: "refused", reason: "invalid" })
      expect(ses.sent).toHaveLength(0)
      expect(credits.left()).toBe(1)
    }
  })

  it("sends a template not listed as marketing on the stream the shop names", async () => {
    const ses = createFakeSes()
    const credits = creditStore(1)
    const result = await relayEmail(deps(credits.store, ses), TENANT, {
      ...message("o:1", "transactional"),
      template: "order_placed",
    })
    expect(result.kind).toBe("sent")
    expect(credits.left()).toBe(1)
  })
})
