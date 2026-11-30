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
  const store: RelayStore = {
    tenantStatusOf: () => Promise.resolve("active"),
    senderOf: () =>
      Promise.resolve({ domain: "shop.com.tr", status: "verified", sesTenantName: "qt-shop" }),
    isSuppressed: () => Promise.resolve(false),
    claim: ({ key }): Promise<MessageClaim> => {
      if (claims.has(key)) {
        const id = claims.get(key)
        return Promise.resolve(id ? { kind: "sent", messageId: id } : { kind: "in_flight" })
      }
      claims.set(key, null)
      return Promise.resolve({ kind: "claimed", id: key })
    },
    countDay: () => Promise.resolve(claims.size),
    settle: (id, messageId) => {
      claims.set(id, messageId)
      return Promise.resolve()
    },
    release: (id) => {
      claims.delete(id)
      released.push(id)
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
  return { store, charges, released, left: () => left }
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
  template: "marketing_campaign",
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
    ses.failNext("send")
    const failed = await relayEmail(deps(credits.store, ses), TENANT, message("c:1", "marketing"))
    expect(failed).toEqual({ kind: "refused", reason: "unavailable" })
    expect(credits.left()).toBe(1)
    const retried = await relayEmail(deps(credits.store, ses), TENANT, message("c:1", "marketing"))
    expect(retried.kind).toBe("sent")
    expect(credits.left()).toBe(0)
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
})
