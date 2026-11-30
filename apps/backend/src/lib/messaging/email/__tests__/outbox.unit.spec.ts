import {
  OUTBOX_DAY_WAIT_MAX_MS,
  OUTBOX_MAX_ATTEMPTS,
  attemptDelivery,
  backoffMs,
  nextDayAt,
} from "../outbox"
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

  it("gives up a send the relay calls uncertain, never trying it again", async () => {
    const { store, rows } = memory()
    const unknown = relay(0, new RelayError("uncertain", true))
    const outcome = await attemptDelivery(store, unknown.transport, row(0), NOW)
    expect(outcome).toEqual({ kind: "failed", code: "uncertain", suppressed: false })
    expect(rows.get("emout_1")).toMatchObject({ status: "failed", error: "uncertain" })
  })

  it.each(["daily_cap", "warmup_cap"])("waits for the next UTC day after %s", async (code) => {
    const { store, rows } = memory()
    const capped = relay(0, new RelayError(code, false))
    const outcome = await attemptDelivery(store, capped.transport, row(0), NOW)
    expect(outcome.kind).toBe("retry")
    const at = outcome.kind === "retry" ? outcome.at.getTime() : 0
    const midnight = Date.UTC(2026, 11, 1)
    expect(at).toBeGreaterThanOrEqual(midnight)
    expect(at).toBeLessThan(midnight + 60 * 60 * 1000)
    // A full day is not a failed try: the count stays
    expect(rows.get("emout_1")).toMatchObject({ status: "pending", attempts: 0, error: code })
  })

  it("keeps a large campaign waiting past ten full days, giving it up at 30 days old", async () => {
    const { store, rows } = memory()
    const capped = relay(0, new RelayError("warmup_cap", false))
    const created = new Date(NOW.getTime() - 20 * 24 * 60 * 60 * 1000)
    const waiting = { ...row(OUTBOX_MAX_ATTEMPTS - 1), createdAt: created }
    expect((await attemptDelivery(store, capped.transport, waiting, NOW)).kind).toBe("retry")
    expect(rows.get("emout_1")).toMatchObject({ attempts: OUTBOX_MAX_ATTEMPTS - 1 })
    const old = { ...row(3), createdAt: new Date(NOW.getTime() - OUTBOX_DAY_WAIT_MAX_MS) }
    expect(await attemptDelivery(store, capped.transport, old, NOW)).toEqual({
      kind: "failed",
      code: "warmup_cap",
      suppressed: false,
    })
    expect(rows.get("emout_1")).toMatchObject({ status: "failed", error: "warmup_cap" })
  })

  it("spreads the next day's rows by their id, the same row the same way", () => {
    const late = new Date("2026-11-30T23:59:59Z")
    expect(nextDayAt(late, "emout_a")).toEqual(nextDayAt(NOW, "emout_a"))
    expect(nextDayAt(NOW, "emout_a")).not.toEqual(nextDayAt(NOW, "emout_b"))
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
