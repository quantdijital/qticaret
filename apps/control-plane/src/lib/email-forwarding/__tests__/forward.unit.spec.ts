import { createFakeSes } from "../../email-relay/ses-fake"
import type { FakeSes } from "../../email-relay/ses-fake"
import { createFakeInboundBucket } from "../bucket"
import type { FakeInboundBucket } from "../bucket"
import { forwardReceived } from "../forward"
import type { ForwardDeps, ForwardShop, ForwardStore } from "../forward"
import type { ReceiptNotification } from "../inbound"
import { receiptOf } from "../inbound"
import { FORWARD_MARKER } from "../rewrite"

const NOW = new Date("2026-11-30T10:00:00Z")
const BUCKET = "qt-inbound"
const KEY = "inbound/abc"

const shop = (over: Partial<ForwardShop> = {}): ForwardShop => ({
  tenantId: "ten_shop",
  status: "active",
  shopName: "Atölye",
  domain: "shop.example",
  sesTenantName: "qt-ten_shop",
  senderStatus: "verified",
  enabled: true,
  mxState: "ours",
  routes: new Map([
    ["info", "emfwt_owner"],
    ["satis", "emfwt_pending"],
  ]),
  catchAllTargetId: null,
  verifiedTargets: new Set(["emfwt_owner"]),
  ...over,
})

function memoryStore(shops: ForwardShop[], addresses: Record<string, string>) {
  const claims = new Map<string, { id: string; tenantId: string; messageId: string | null }>()
  const days = new Map<string, number>()
  let next = 0
  const store: ForwardStore = {
    shopForDomain: (domain) =>
      Promise.resolve(shops.find((candidate) => candidate.domain === domain) ?? null),
    targetAddress: (_tenant, id) => Promise.resolve(addresses[id] ?? null),
    claim: ({ inboundId, targetId, tenantId }) => {
      const key = `${inboundId}|${targetId}`
      if (claims.has(key)) {
        return Promise.resolve(null)
      }
      next += 1
      const id = `emfwm_${String(next)}`
      claims.set(key, { id, tenantId, messageId: null })
      return Promise.resolve(id)
    },
    settle: (id, messageId) => {
      for (const [key, claim] of claims) {
        if (claim.id === id) {
          if (messageId === null) {
            claims.delete(key)
          } else {
            claim.messageId = messageId
          }
        }
      }
      return Promise.resolve()
    },
    takeDay: (tenantId, day, cap) => {
      const key = `${tenantId}|${day}`
      const taken = days.get(key) ?? 0
      if (taken >= cap) {
        return Promise.resolve(false)
      }
      days.set(key, taken + 1)
      return Promise.resolve(true)
    },
    giveBackDay: (tenantId, day) => {
      const key = `${tenantId}|${day}`
      days.set(key, Math.max((days.get(key) ?? 0) - 1, 0))
      return Promise.resolve()
    },
  }
  return { store, claims, days }
}

const MESSAGE = Buffer.from(
  [
    "From: Ali <ali@sender.example>",
    "To: info@shop.example",
    "Subject: Merhaba",
    "DKIM-Signature: v=1; d=sender.example",
    "",
    "gövde",
  ].join("\r\n"),
  "utf8"
)

function notification(
  over: Partial<ReceiptNotification["receipt"]> = {},
  messageId = "ses-in-1"
): ReceiptNotification {
  const parsed = receiptOf(
    JSON.stringify({
      notificationType: "Received",
      mail: { messageId, source: "ali@sender.example", destination: ["info@shop.example"] },
      receipt: {
        recipients: ["info@shop.example"],
        spamVerdict: { status: "PASS" },
        virusVerdict: { status: "PASS" },
        dmarcVerdict: { status: "PASS" },
        action: { type: "S3", bucketName: BUCKET, objectKey: KEY },
        ...over,
      },
    })
  )
  if (!parsed) {
    throw new Error("bad fixture")
  }
  return parsed
}

let ses: FakeSes
let bucket: FakeInboundBucket

function deps(
  shops: ForwardShop[] = [shop()],
  addresses: Record<string, string> = { emfwt_owner: "owner@gmail.example" },
  over: Partial<ForwardDeps> = {}
) {
  const memory = memoryStore(shops, addresses)
  const value: ForwardDeps = {
    store: memory.store,
    ses,
    bucket,
    bucketName: BUCKET,
    configurationSet: "forwarding",
    tenantName: "qt-forwarding",
    dailyCap: 200,
    maxBytes: 1024 * 1024,
    now: NOW,
    ...over,
  }
  return { deps: value, claims: memory.claims, days: memory.days }
}

beforeEach(() => {
  ses = createFakeSes()
  bucket = createFakeInboundBucket()
  bucket.put(BUCKET, KEY, MESSAGE)
})

describe("forwardReceived", () => {
  it("forwards to the verified target as the shop, then deletes the message", async () => {
    const { deps: d } = deps()
    const outcome = await forwardReceived(d, notification())
    expect(outcome).toEqual({ forwarded: 1, failed: 0, skipped: {} })
    expect(ses.sentRaw).toHaveLength(1)
    const sent = ses.sentRaw[0]
    expect(sent?.to).toBe("owner@gmail.example")
    // review O5: the platform's forwarding tenant, never the shop's own (qt-ten_shop)
    expect(sent?.tenantName).toBe("qt-forwarding")
    // PR #582 review D-1: SES checks this address's identity against the shared tenant
    expect(sent?.from).toBe("yonlendirme@shop.example")
    expect(sent?.configurationSet).toBe("forwarding")
    expect(sent?.tags).toEqual({ shop_id: "ten_shop", stream: "forwarding" })
    const text = sent?.raw.toString("utf8") ?? ""
    expect(text).toMatch(/^From: .+ <yonlendirme@shop\.example>\r\n/)
    expect(text).toContain("Reply-To: ali@sender.example")
    expect(text).not.toContain("DKIM-Signature")
    expect(bucket.objects.size).toBe(0)
  })

  it.each([
    ["spam", { spamVerdict: { status: "FAIL" } }],
    ["virus", { virusVerdict: { status: "FAIL" } }],
    ["dmarc_reject", { dmarcVerdict: { status: "FAIL" }, dmarcPolicy: "REJECT" }],
    // review D3: a rule that does not scan sends no verdicts; nothing goes unchecked
    ["unscanned", { spamVerdict: undefined }],
    ["unscanned", { virusVerdict: undefined }],
  ])("drops a %s verdict without sending, and deletes it", async (reason, over) => {
    const { deps: d } = deps()
    const outcome = await forwardReceived(d, notification(over))
    expect(outcome.skipped).toEqual({ [reason]: 1 })
    expect(ses.sentRaw).toHaveLength(0)
    expect(bucket.objects.size).toBe(0)
  })

  it("lets a DMARC failure through when the sender does not ask for rejection", async () => {
    const { deps: d } = deps()
    const outcome = await forwardReceived(
      d,
      notification({ dmarcVerdict: { status: "FAIL" }, dmarcPolicy: "none" })
    )
    expect(outcome.forwarded).toBe(1)
  })

  it("never forwards to a target that is not verified", async () => {
    const { deps: d } = deps([shop()], {
      emfwt_owner: "owner@gmail.example",
      emfwt_pending: "new@gmail.example",
    })
    const outcome = await forwardReceived(d, notification({ recipients: ["satis@shop.example"] }))
    expect(outcome.skipped).toEqual({ target_unverified: 1 })
    expect(ses.sentRaw).toHaveLength(0)
  })

  it("stops at the shop's daily cap", async () => {
    const { deps: d, claims, days } = deps(undefined, undefined, { dailyCap: 1 })
    days.set("ten_shop|2026-11-30", 1)
    const warn = jest.fn()
    const outcome = await forwardReceived({ ...d, warn }, notification())
    expect(outcome.skipped).toEqual({ daily_cap: 1 })
    // The claim taken before the cap was reached goes back
    expect(claims.size).toBe(0)
    expect(warn).toHaveBeenCalledWith("cp.email_forward_daily_cap", { tenant_id: "ten_shop" })
    expect(ses.sentRaw).toHaveLength(0)
  })

  it("forwards a repeated notification once", async () => {
    const { deps: d } = deps()
    await forwardReceived(d, notification())
    bucket.put(BUCKET, KEY, MESSAGE)
    const again = await forwardReceived(d, notification())
    expect(again.skipped).toEqual({ duplicate: 1 })
    expect(ses.sentRaw).toHaveLength(1)
  })

  it("never forwards one of our own forwards again (loop)", async () => {
    const marked = Buffer.concat([Buffer.from(`${FORWARD_MARKER}: 1\r\n`), MESSAGE])
    bucket.put(BUCKET, KEY, marked)
    const { deps: d } = deps()
    expect((await forwardReceived(d, notification())).skipped).toEqual({ loop: 1 })
    expect(ses.sentRaw).toHaveLength(0)
    expect(bucket.objects.size).toBe(0)
  })

  it("never forwards to a target on the shop's own domain (loop)", async () => {
    const { deps: d } = deps([shop()], { emfwt_owner: "satis@shop.example" })
    expect((await forwardReceived(d, notification())).skipped).toEqual({ loop: 1 })
    expect(ses.sentRaw).toHaveLength(0)
  })

  it("never forwards a message from our own forwarding address (loop)", async () => {
    bucket.put(
      BUCKET,
      KEY,
      Buffer.from("From: yonlendirme@shop.example\r\nSubject: x\r\n\r\nb", "utf8")
    )
    const { deps: d } = deps()
    expect((await forwardReceived(d, notification())).skipped).toEqual({ loop: 1 })
  })

  it("nothing is forwarded for yonlendirme@ itself, even with a catch-all", async () => {
    const { deps: d } = deps([shop({ catchAllTargetId: "emfwt_owner" })])
    const outcome = await forwardReceived(
      d,
      notification({ recipients: ["yonlendirme@shop.example"] })
    )
    expect(outcome.skipped).toEqual({ no_route: 1 })
  })

  it("uses the catch-all and a +tag's base route", async () => {
    const { deps: d } = deps([shop({ catchAllTargetId: "emfwt_owner" })])
    expect(
      (await forwardReceived(d, notification({ recipients: ["kim@shop.example"] }))).forwarded
    ).toBe(1)
    bucket.put(BUCKET, KEY, MESSAGE)
    const tagged = await forwardReceived(
      deps().deps,
      notification({ recipients: ["info+siparis@shop.example"] }, "ses-in-2")
    )
    expect(tagged.forwarded).toBe(1)
  })

  it.each([
    ["off", shop({ enabled: false })],
    ["off", shop({ mxState: "other" })],
    ["sender_not_ready", shop({ senderStatus: "paused" })],
    ["not_served", shop({ status: "suspended" })],
  ])("skips a shop that is %s", async (reason, candidate) => {
    const { deps: d } = deps([candidate])
    expect((await forwardReceived(d, notification())).skipped).toEqual({ [reason]: 1 })
    expect(ses.sentRaw).toHaveLength(0)
  })

  it("ignores a notification naming another bucket and touches nothing", async () => {
    const { deps: d } = deps()
    const outcome = await forwardReceived(
      d,
      notification({ action: { type: "S3", bucketName: "elsewhere", objectKey: KEY } })
    )
    expect(outcome.skipped).toEqual({ foreign_bucket: 1 })
    expect(bucket.objects.size).toBe(1)
  })

  it("keeps the message and gives the claim back when SES refuses, so a retry sends it", async () => {
    const { deps: d, claims } = deps()
    ses.failNext("sendRaw")
    const outcome = await forwardReceived(d, notification())
    expect(outcome.failed).toBe(1)
    expect(claims.size).toBe(0)
    expect(bucket.objects.size).toBe(1)
    expect((await forwardReceived(d, notification())).forwarded).toBe(1)
  })

  it.each(["MessageRejected", "BadRequestException"])(
    "drops a message SES rejects as it is (%s): no retry, its slot given back (review D4)",
    async (name) => {
      const { deps: d, claims, days } = deps()
      ses.failNext("sendRaw", name)
      const outcome = await forwardReceived(d, notification())
      expect(outcome).toEqual({ forwarded: 0, failed: 0, skipped: { rejected: 1 } })
      expect(claims.size).toBe(0)
      expect(days.get("ten_shop|2026-11-30")).toBe(0)
      expect(bucket.objects.size).toBe(0)
    }
  )

  it("takes the day's slots one by one: the cap's last slot goes once (review D5)", async () => {
    const { deps: d } = deps(undefined, undefined, { dailyCap: 1 })
    bucket.put(BUCKET, "inbound/def", MESSAGE)
    const [first, second] = await Promise.all([
      forwardReceived(d, notification({}, "ses-in-1")),
      forwardReceived(
        d,
        notification(
          { action: { type: "S3", bucketName: BUCKET, objectKey: "inbound/def" } },
          "ses-in-2"
        )
      ),
    ])
    expect(first.forwarded + second.forwarded).toBe(1)
    expect(ses.sentRaw).toHaveLength(1)
  })

  it("drops a message larger than the limit", async () => {
    const { deps: d } = deps(undefined, undefined, { maxBytes: 10 })
    expect((await forwardReceived(d, notification())).skipped).toEqual({ too_large: 1 })
    expect(bucket.objects.size).toBe(0)
  })
})
