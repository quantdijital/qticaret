import { EMAIL_RELAY_FINAL_REFUSALS, emailRelayRequestSchema } from "@qticaret/types/control-plane"
import type { EmailRelayRequest, TenantStatus } from "@qticaret/types/control-plane"
import type { MessageClaim } from "../../../modules/email-sending/service"
import { relayEmail } from "../relay"
import type { RelayDeps, RelaySender, RelayStore } from "../relay"
import { createFakeSes } from "../ses-fake"
import type { FakeSes } from "../ses-fake"

const TENANT = "ten_01shop"
const NOW = new Date("2026-11-30T10:00:00Z")

interface Row {
  id: string
  key: string
  day: string
  messageId: string | null
}

function memoryStore(
  sender: RelaySender | null,
  suppressed: string[] = [],
  status: TenantStatus | null = "active"
) {
  const rows: Row[] = []
  let next = 0
  const store: RelayStore = {
    tenantStatusOf: () => Promise.resolve(status),
    senderOf: () => Promise.resolve(sender),
    isSuppressed: (_tenant, hash) => Promise.resolve(suppressed.includes(hash)),
    claim: ({ key, now }): Promise<MessageClaim> => {
      const held = rows.find((row) => row.key === key)
      if (held) {
        return Promise.resolve(
          held.messageId ? { kind: "sent", messageId: held.messageId } : { kind: "in_flight" }
        )
      }
      next += 1
      const row = {
        id: `emmsg_${String(next)}`,
        key,
        day: now.toISOString().slice(0, 10),
        messageId: null,
      }
      rows.push(row)
      return Promise.resolve({ kind: "claimed", id: row.id })
    },
    countDay: (_tenant, day) => Promise.resolve(rows.filter((row) => row.day === day).length),
    settle: (id, messageId) => {
      const row = rows.find((each) => each.id === id)
      if (row) {
        row.messageId = messageId
      }
      return Promise.resolve()
    },
    release: (id) => {
      rows.splice(
        rows.findIndex((row) => row.id === id),
        1
      )
      return Promise.resolve()
    },
    // Credits are relay-credits.unit.spec.ts's: here always one left
    charge: () => Promise.resolve({ kind: "charged", bucket: "plan" }),
    refund: () => Promise.resolve(),
    fail: () => Promise.resolve(),
    // The warm-up and the uncertain mark are relay-warmup.unit.spec.ts's and relay-credits'
    countMarketingDay: () => Promise.resolve(0),
    markSending: () => Promise.resolve(),
    markUncertain: () => Promise.resolve(),
    noteWarmupSend: () => Promise.resolve(),
  }
  return { store, rows }
}

const VERIFIED: RelaySender = {
  domain: "shop.com.tr",
  status: "verified",
  sesTenantName: "qt-ten_01shop",
  warmup: {
    startedAt: new Date("2026-01-01T00:00:00Z"),
    heldAt: null,
    override: null,
    sent: 1_000_000,
  },
}

function deps(store: RelayStore, ses: FakeSes, dailyCap = 100): RelayDeps {
  return {
    store,
    ses,
    account: {
      region: "eu-central-1",
      accountId: "123456789012",
      configurationSets: { transactional: "qt-tx", marketing: "qt-mk" },
    },
    dailyCap,
    hashAddress: (address) => `h:${address.toLowerCase()}`,
    now: NOW,
  }
}

const email = (overrides: Partial<EmailRelayRequest> = {}): EmailRelayRequest => ({
  idempotency_key: "order_placed:email:order_1",
  stream: "transactional",
  from: { email: "siparis@shop.com.tr", name: "Dükkan" },
  to: "ayse@example.com",
  reply_to: "destek@shop.com.tr",
  subject: "Siparişiniz alındı",
  html: "<p>Merhaba</p>",
  text: "Merhaba",
  template: "order_placed",
  list_unsubscribe: null,
  ...overrides,
})

describe("relayEmail (docs/27 M1)", () => {
  it("sends under the shop's tenant, its stream's configuration set and the shop_id tag", async () => {
    const ses = createFakeSes()
    const { store } = memoryStore(VERIFIED)
    const result = await relayEmail(deps(store, ses), TENANT, email())
    expect(result.kind).toBe("sent")
    expect(ses.sent).toHaveLength(1)
    expect(ses.sent[0]).toMatchObject({
      tenantName: "qt-ten_01shop",
      configurationSet: "qt-tx",
      to: "ayse@example.com",
      // relay_message: the claim, so SES's events can settle an unknown send
      tags: {
        shop_id: TENANT,
        stream: "transactional",
        template: "order_placed",
        relay_message: "emmsg_1",
      },
    })
    // A non-ASCII display name goes as an encoded word
    expect(ses.sent[0]?.from).toBe("=?UTF-8?B?RMO8a2thbg==?= <siparis@shop.com.tr>")
  })

  it("sends marketing through the marketing set, its unsubscribe pair kept (RFC 8058)", async () => {
    const ses = createFakeSes()
    const { store } = memoryStore(VERIFIED)
    const leave = {
      "List-Unsubscribe": "<https://api.shop.com.tr/u/abc>",
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" as const,
    }
    await relayEmail(
      deps(store, ses),
      TENANT,
      email({
        stream: "marketing",
        from: { email: "kampanya@news.shop.com.tr", name: "Shop" },
        list_unsubscribe: leave,
      })
    )
    expect(ses.sent[0]?.configurationSet).toBe("qt-mk")
    expect(ses.sent[0]?.headers).toEqual([
      { name: "List-Unsubscribe", value: "<https://api.shop.com.tr/u/abc>" },
      { name: "List-Unsubscribe-Post", value: "List-Unsubscribe=One-Click" },
    ])
  })

  it.each([
    ["another shop's domain", "x@other.com"],
    ["a domain that only ends the same", "x@evilshop.com.tr"],
    ["a parent of the domain", "x@com.tr"],
  ])("refuses a From on %s", async (_case, from) => {
    const ses = createFakeSes()
    const { store, rows } = memoryStore(VERIFIED)
    const result = await relayEmail(
      deps(store, ses),
      TENANT,
      email({ from: { email: from, name: "" } })
    )
    expect(result).toEqual({ kind: "refused", reason: "domain_not_allowed" })
    expect(ses.sent).toHaveLength(0)
    expect(rows).toHaveLength(0)
  })

  it.each([["suspended"], ["closing"], ["closed"], [null]] as const)(
    "refuses a shop that is %s (final for its outbox), before anything is claimed",
    async (status) => {
      const ses = createFakeSes()
      const { store, rows } = memoryStore(VERIFIED, [], status)
      const result = await relayEmail(deps(store, ses), TENANT, email())
      expect(result).toEqual({ kind: "refused", reason: "unavailable_tenant" })
      expect(EMAIL_RELAY_FINAL_REFUSALS).toContain("unavailable_tenant")
      expect(ses.sent).toHaveLength(0)
      expect(rows).toHaveLength(0)
    }
  )

  it.each([["provisioning"], ["restricted"]] as const)("sends for a %s shop", async (status) => {
    const ses = createFakeSes()
    const result = await relayEmail(
      deps(memoryStore(VERIFIED, [], status).store, ses),
      TENANT,
      email()
    )
    expect(result.kind).toBe("sent")
  })

  it.each([
    [null, "sender_not_ready"],
    [{ ...VERIFIED, status: "pending_dns" as const }, "sender_not_ready"],
    [{ ...VERIFIED, status: "paused" as const }, "paused"],
  ])("refuses without a sending sender (%j)", async (sender, reason) => {
    const ses = createFakeSes()
    const result = await relayEmail(deps(memoryStore(sender).store, ses), TENANT, email())
    expect(result).toEqual({ kind: "refused", reason })
    expect(ses.sent).toHaveLength(0)
  })

  it("refuses an address suppressed at this shop", async () => {
    const ses = createFakeSes()
    const { store } = memoryStore(VERIFIED, ["h:ayse@example.com"])
    expect(await relayEmail(deps(store, ses), TENANT, email())).toEqual({
      kind: "refused",
      reason: "suppressed",
    })
  })

  it("sends a key once: a repeat answers the first send's id", async () => {
    const ses = createFakeSes()
    const { store } = memoryStore(VERIFIED)
    const first = await relayEmail(deps(store, ses), TENANT, email())
    const second = await relayEmail(deps(store, ses), TENANT, email())
    expect(second).toEqual(first)
    expect(ses.sent).toHaveLength(1)
  })

  it("says a key being sent is in flight", async () => {
    const ses = createFakeSes()
    const { store, rows } = memoryStore(VERIFIED)
    rows.push({ id: "emmsg_x", key: email().idempotency_key, day: "2026-11-30", messageId: null })
    expect(await relayEmail(deps(store, ses), TENANT, email())).toEqual({
      kind: "refused",
      reason: "in_flight",
    })
  })

  it("holds the day's cap, the claim given back", async () => {
    const ses = createFakeSes()
    const { store, rows } = memoryStore(VERIFIED)
    expect((await relayEmail(deps(store, ses, 1), TENANT, email())).kind).toBe("sent")
    const over = await relayEmail(deps(store, ses, 1), TENANT, email({ idempotency_key: "k2" }))
    expect(over).toEqual({ kind: "refused", reason: "daily_cap" })
    expect(rows).toHaveLength(1)
  })

  it("gives the claim back when SES fails, so a retry may send", async () => {
    const ses = createFakeSes()
    const { store, rows } = memoryStore(VERIFIED)
    ses.failNext("send", "MessageRejected", 400)
    expect(await relayEmail(deps(store, ses), TENANT, email())).toEqual({
      kind: "refused",
      reason: "unavailable",
    })
    expect(rows).toHaveLength(0)
    expect((await relayEmail(deps(store, ses), TENANT, email())).kind).toBe("sent")
  })
})

describe("the relay request's schema", () => {
  const body = { ...email() }

  it("takes a well-formed message", () => {
    expect(emailRelayRequestSchema.safeParse(body).success).toBe(true)
  })

  it.each([
    ["content over 512 KB", { html: "x".repeat(512 * 1024) }],
    ["an unknown stream", { stream: "bulk" }],
    [
      "a header with a line break",
      {
        list_unsubscribe: {
          "List-Unsubscribe": "<a>\r\nBcc: x",
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      },
    ],
    ["an extra field", { price: 1 }],
    ["two recipients", { to: "a@b.com, c@d.com" }],
  ])("refuses %s", (_case, change) => {
    expect(emailRelayRequestSchema.safeParse({ ...body, ...change }).success).toBe(false)
  })
})
