import { OUTBOX_MAX_ATTEMPTS, attemptDelivery, backoffMs } from "../outbox"
import type { OutboxRow, OutboxStore } from "../outbox"
import { RelayError } from "../relay"
import type { EmailTransport, OutgoingEmail } from "../transports"

const NOW = new Date("2026-11-30T10:00:00Z")

const EMAIL: OutgoingEmail = {
  from: { email: "siparis@shop.com.tr", name: "Shop" },
  to: "ayse@example.com",
  replyTo: null,
  subject: "Siparişiniz alındı",
  html: "<p>Merhaba</p>",
  text: "Merhaba",
  template: "order_placed",
  idempotencyKey: "order_placed:email:order_1",
}

/** The outbox's rows in memory, with the relay's own rule: one key, one e-mail. */
function memory() {
  const rows = new Map<
    string,
    { status: string; attempts: number; nextAt: Date | null; error: string | null }
  >()
  const store: OutboxStore = {
    markSent: (id) => {
      rows.set(id, {
        status: "sent",
        attempts: (rows.get(id)?.attempts ?? 0) + 1,
        nextAt: null,
        error: null,
      })
      return Promise.resolve()
    },
    markRetry: (id, attempts, nextAt, error) => {
      rows.set(id, { status: "pending", attempts, nextAt, error })
      return Promise.resolve()
    },
    markFailed: (id, attempts, error) => {
      rows.set(id, { status: "failed", attempts, nextAt: null, error })
      return Promise.resolve()
    },
  }
  return { store, rows }
}

/** A relay that is down `downFor` times, then sends each key once. */
function relay(downFor: number, refusal?: RelayError) {
  const delivered = new Map<string, string>()
  let calls = 0
  const transport: EmailTransport = {
    name: "relay",
    send: (email) => {
      calls += 1
      if (refusal) {
        return Promise.reject(refusal)
      }
      if (calls <= downFor) {
        return Promise.reject(new RelayError("unreachable", false))
      }
      const id = delivered.get(email.idempotencyKey) ?? `ses-${String(delivered.size + 1)}`
      delivered.set(email.idempotencyKey, id)
      return Promise.resolve({ id })
    },
  }
  return { transport, delivered, calls: () => calls }
}

const row = (attempts = 0): OutboxRow => ({ id: "emout_1", attempts, email: EMAIL })

describe("the outbox's retries (docs/27 M1)", () => {
  it("waits 30 s, then twice as long each time, at most six hours", () => {
    expect([1, 2, 3, 4].map(backoffMs)).toEqual([30_000, 60_000, 120_000, 240_000])
    expect(backoffMs(30)).toBe(6 * 60 * 60 * 1000)
  })

  it("keeps the e-mail while the relay is down, and sends it once when it is back", async () => {
    const { store, rows } = memory()
    const down = relay(2)
    const first = await attemptDelivery(store, down.transport, row(0), NOW)
    expect(first).toEqual({
      kind: "retry",
      at: new Date(NOW.getTime() + 30_000),
      code: "unreachable",
    })
    const second = await attemptDelivery(store, down.transport, row(1), NOW)
    expect(second.kind).toBe("retry")
    const third = await attemptDelivery(store, down.transport, row(2), NOW)
    expect(third).toEqual({ kind: "sent", messageId: "ses-1" })
    expect(rows.get("emout_1")?.status).toBe("sent")
    expect(down.delivered.size).toBe(1)
  })

  it("gives up at once on a refusal no retry helps, saying a suppression", async () => {
    const { store, rows } = memory()
    const refused = relay(0, new RelayError("suppressed", true))
    const outcome = await attemptDelivery(store, refused.transport, row(0), NOW)
    expect(outcome).toEqual({ kind: "failed", code: "suppressed", suppressed: true })
    expect(rows.get("emout_1")).toMatchObject({ status: "failed", attempts: 1 })
  })

  it("gives up after its last try", async () => {
    const { store, rows } = memory()
    const down = relay(100)
    const outcome = await attemptDelivery(store, down.transport, row(OUTBOX_MAX_ATTEMPTS - 1), NOW)
    expect(outcome).toEqual({ kind: "failed", code: "unreachable", suppressed: false })
    expect(rows.get("emout_1")?.attempts).toBe(OUTBOX_MAX_ATTEMPTS)
  })

  it("retries a transport's unnamed failure under its own code", async () => {
    const { store } = memory()
    const broken: EmailTransport = { name: "relay", send: () => Promise.reject(new Error("boom")) }
    expect(await attemptDelivery(store, broken, row(0), NOW)).toMatchObject({
      kind: "retry",
      code: "transport_error",
    })
  })
})
