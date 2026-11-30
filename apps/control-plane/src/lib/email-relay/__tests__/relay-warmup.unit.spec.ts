import { EMAIL_RELAY_DAY_REFUSALS, EMAIL_RELAY_FINAL_REFUSALS } from "@qticaret/types/control-plane"
import type { EmailRelayRequest, EmailStream } from "@qticaret/types/control-plane"
import type { MessageClaim } from "../../../modules/email-sending/service"
import { relayEmail } from "../relay"
import type { RelayDeps, RelaySender, RelayStore } from "../relay"
import { createFakeSes } from "../ses-fake"
import type { WarmupState } from "../warmup"

const TENANT = "ten_01shop"
const NOW = new Date("2026-11-30T10:00:00Z")

/** A store of claims by key and stream; the warm-up's start and the uncertain marks kept. */
function warmupStore(warmup: WarmupState, held: Record<string, MessageClaim> = {}) {
  const claims = new Map<string, EmailStream>()
  const released: string[] = []
  const charged: string[] = []
  const started: Date[] = []
  const sender: RelaySender = {
    domain: "shop.com.tr",
    status: "verified",
    sesTenantName: "qt-shop",
    warmup,
  }
  const store: RelayStore = {
    tenantStatusOf: () => Promise.resolve("active"),
    senderOf: () => Promise.resolve(sender),
    isSuppressed: () => Promise.resolve(false),
    claim: ({ key, stream }) => {
      const known = held[key]
      if (known) {
        return Promise.resolve(known)
      }
      claims.set(key, stream)
      return Promise.resolve({ kind: "claimed", id: key })
    },
    countDay: () => Promise.resolve(claims.size),
    countMarketingDay: () =>
      Promise.resolve([...claims.values()].filter((stream) => stream === "marketing").length),
    settle: () => Promise.resolve(),
    release: (id) => {
      claims.delete(id)
      released.push(id)
      return Promise.resolve()
    },
    fail: () => Promise.resolve(),
    markSending: () => Promise.resolve(),
    markUncertain: () => Promise.resolve(),
    noteWarmupSend: (_tenant, now) => {
      started.push(now)
      return Promise.resolve()
    },
    charge: (_tenant, key) => {
      charged.push(key)
      return Promise.resolve({ kind: "charged", bucket: "plan" })
    },
    refund: () => Promise.resolve(),
  }
  return { store, released, charged, started }
}

const deps = (store: RelayStore, dailyCap = 5000): RelayDeps => ({
  store,
  ses: createFakeSes(),
  account: {
    region: "eu-central-1",
    accountId: "123456789012",
    configurationSets: { transactional: "qt-tx", marketing: "qt-mk" },
  },
  dailyCap,
  hashAddress: (address) => `h:${address}`,
  now: NOW,
})

const message = (key: string, stream: EmailStream): EmailRelayRequest => ({
  idempotency_key: key,
  stream,
  from: { email: "bilgi@shop.com.tr", name: "Shop" },
  to: "ayse@example.com",
  reply_to: null,
  subject: "Merhaba",
  html: "<p>Merhaba</p>",
  text: "Merhaba",
  template: stream === "marketing" ? "marketing_campaign" : "order_placed",
  list_unsubscribe: null,
})

const DAY = 24 * 60 * 60 * 1000
const startedDaysAgo = (days: number): WarmupState => ({
  startedAt: new Date(NOW.getTime() - days * DAY),
  heldAt: null,
  override: null,
  sent: 1_000_000,
})

describe("the relay's marketing warm-up (docs/27 M1)", () => {
  it("refuses marketing past the step's limit with warmup_cap, the claim back, no credit", async () => {
    const shop = warmupStore({ ...startedDaysAgo(1), override: 2 })
    const store = deps(shop.store)
    expect((await relayEmail(store, TENANT, message("m:1", "marketing"))).kind).toBe("sent")
    expect((await relayEmail(store, TENANT, message("m:2", "marketing"))).kind).toBe("sent")
    const third = await relayEmail(store, TENANT, message("m:3", "marketing"))
    expect(third).toEqual({ kind: "refused", reason: "warmup_cap" })
    expect(shop.released).toEqual(["m:3"])
    expect(shop.charged).toEqual(["m:1", "m:2"])
  })

  it("never holds transactional e-mail to the warm-up", async () => {
    const shop = warmupStore({ ...startedDaysAgo(1), override: 0 })
    const store = deps(shop.store)
    expect((await relayEmail(store, TENANT, message("o:1", "transactional"))).kind).toBe("sent")
    expect((await relayEmail(store, TENANT, message("o:2", "transactional"))).kind).toBe("sent")
    expect(await relayEmail(store, TENANT, message("m:1", "marketing"))).toEqual({
      kind: "refused",
      reason: "warmup_cap",
    })
  })

  it("counts marketing only toward the step: a day of orders leaves the campaign its 200", async () => {
    const shop = warmupStore(startedDaysAgo(0))
    const store = deps(shop.store)
    for (let index = 0; index < 250; index += 1) {
      await relayEmail(store, TENANT, message(`o:${String(index)}`, "transactional"))
    }
    expect((await relayEmail(store, TENANT, message("m:1", "marketing"))).kind).toBe("sent")
  })

  it("lets a warmed-up shop send up to the day's cap", async () => {
    const shop = warmupStore(startedDaysAgo(30))
    const result = await relayEmail(deps(shop.store, 1), TENANT, message("m:1", "marketing"))
    expect(result.kind).toBe("sent")
  })

  it("starts and counts the ramp on marketing only, never on an order's e-mail (ORTA-2)", async () => {
    const fresh = warmupStore({ startedAt: null, heldAt: null, override: null, sent: 0 })
    await relayEmail(deps(fresh.store), TENANT, message("o:1", "transactional"))
    expect(fresh.started).toEqual([])
    await relayEmail(deps(fresh.store), TENANT, message("m:1", "marketing"))
    expect(fresh.started).toEqual([NOW])
  })

  it("stops counting once the ramp is over by days and volume", async () => {
    const done = warmupStore(startedDaysAgo(30))
    await relayEmail(deps(done.store), TENANT, message("m:1", "marketing"))
    expect(done.started).toEqual([])
    const old = warmupStore({ ...startedDaysAgo(30), sent: 10 })
    await relayEmail(deps(old.store), TENANT, message("m:1", "marketing"))
    expect(old.started).toEqual([NOW])
  })

  it("is a refusal the shop's outbox retries on the next day", () => {
    expect(EMAIL_RELAY_FINAL_REFUSALS).not.toContain("warmup_cap")
    expect(EMAIL_RELAY_DAY_REFUSALS).toContain("warmup_cap")
  })
})

describe("an uncertain claim (docs/27 M2 review)", () => {
  it("answers the final uncertain, sends nothing and takes no credit", async () => {
    const shop = warmupStore(startedDaysAgo(30), { "m:1": { kind: "uncertain" } })
    const store = deps(shop.store)
    const result = await relayEmail(store, TENANT, message("m:1", "marketing"))
    expect(result).toEqual({ kind: "refused", reason: "uncertain" })
    expect(shop.charged).toEqual([])
    expect(EMAIL_RELAY_FINAL_REFUSALS).toContain("uncertain")
  })
})
