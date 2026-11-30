import { randomBytes } from "node:crypto"
import type { MedusaContainer } from "@medusajs/framework/types"
import { moduleIntegrationTestRunner } from "@medusajs/test-utils"
import { EMAIL_OUTBOX_MODULE } from ".."
import type EmailOutboxModuleService from "../service"
import { OUTBOX_LEASE_MS, OUTBOX_MAX_ATTEMPTS } from "../../../lib/messaging/email/outbox"
import { RelayError } from "../../../lib/messaging/email/relay"
import { flushOutbox, sendThroughOutbox } from "../../../lib/messaging/email/relay-outbox"
import type { EmailTransport, OutgoingEmail } from "../../../lib/messaging/email/transports"

jest.setTimeout(120 * 1000)

let serial = 0

const email = (change: Partial<OutgoingEmail> = {}): OutgoingEmail => {
  serial += 1
  return {
    from: { email: "bildirim@magaza.example.com", name: "Mağaza" },
    to: `ayse${String(serial)}@example.org`,
    replyTo: null,
    subject: "Siparişiniz alındı",
    html: "<p>Merhaba</p>",
    text: "Merhaba",
    template: "order_placed",
    idempotencyKey: `order_placed:email:order_${String(serial)}`,
    stream: "transactional",
    ...change,
  }
}

/** A relay that answers as told, and counts what reached it. */
function relay(answers: (() => Promise<{ id: string }>)[] = []) {
  const sent: OutgoingEmail[] = []
  const transport: EmailTransport = {
    name: "relay",
    send: (message) => {
      sent.push(message)
      const next = answers.shift()
      return next ? next() : Promise.resolve({ id: `ses-${String(sent.length)}` })
    },
  }
  return { transport, sent }
}

const down = () => Promise.reject(new RelayError("unreachable", false))

/**
 * docs/27 M1, adr/0090 §3: the shop's outbox in front of the control
 * plane's relay, on a real database. An e-mail is written before its first
 * try; the relay down, it waits (encrypted) and the job sends it later,
 * once; the same key is never a second e-mail; a final refusal gives it up
 * and wipes the message; a claim skips rows another run holds.
 */
moduleIntegrationTestRunner<EmailOutboxModuleService>({
  moduleName: EMAIL_OUTBOX_MODULE,
  resolve: "./src/modules/email-outbox",
  moduleOptions: { encryptionKey: randomBytes(32).toString("hex") },
  testSuite: ({ service }) => {
    const container = {
      resolve: (name: string): unknown => {
        if (name !== EMAIL_OUTBOX_MODULE) {
          throw new Error(`not in this test: ${name}`)
        }
        return service
      },
    } as unknown as Pick<MedusaContainer, "resolve">
    const rowOf = async (key: string) => {
      const [row] = await service.listEmailOutboxes({ idempotency_key: key })
      return row
    }

    it("keeps an e-mail the relay could not take, encrypted, and the job sends it once later", async () => {
      const message = email()
      const first = relay([down])
      const queued = await sendThroughOutbox(container, first.transport, message)

      const waiting = await rowOf(message.idempotencyKey)
      expect(waiting).toMatchObject({ id: queued.id, status: "pending", attempts: 1 })
      expect(waiting?.last_error).toBe("unreachable")
      expect(waiting?.payload_encrypted).not.toContain(message.to)
      expect(waiting?.payload_encrypted).not.toContain("Merhaba")

      // Not due yet: nothing is claimed
      const job = relay()
      expect(await flushOutbox(container, job.transport, new Date())).toEqual({
        sent: 0,
        retry: 0,
        failed: 0,
      })
      const later = new Date(Date.now() + 60 * 1000)
      expect(await flushOutbox(container, job.transport, later)).toEqual({
        sent: 1,
        retry: 0,
        failed: 0,
      })
      expect(job.sent).toEqual([message])
      const settled = await rowOf(message.idempotencyKey)
      expect(settled).toMatchObject({ status: "sent", message_id: "ses-1", attempts: 2 })
      expect(settled?.payload_encrypted).toBeNull()
      // Sent rows are not claimed again
      expect((await flushOutbox(container, job.transport, later)).sent).toBe(0)
    })

    it("sends the same key once, and answers the first send's id", async () => {
      const message = email()
      const { transport, sent } = relay()
      const first = await sendThroughOutbox(container, transport, message)
      const again = await sendThroughOutbox(container, transport, { ...message, subject: "İkinci" })
      expect(first).toEqual({ id: "ses-1" })
      expect(again).toEqual({ id: "ses-1" })
      expect(sent).toHaveLength(1)
    })

    it("gives up at once on a final refusal, wipes the message, and refuses the key again", async () => {
      const message = email()
      const { transport } = relay([
        () => Promise.reject(new RelayError("domain_not_allowed", true)),
      ])
      await expect(sendThroughOutbox(container, transport, message)).rejects.toMatchObject({
        code: "domain_not_allowed",
        final: true,
      })
      const row = await rowOf(message.idempotencyKey)
      expect(row).toMatchObject({ status: "failed", attempts: 1, last_error: "domain_not_allowed" })
      expect(row?.payload_encrypted).toBeNull()
      await expect(sendThroughOutbox(container, transport, message)).rejects.toMatchObject({
        code: "outbox_failed",
      })
    })

    it("gives up after the last try", async () => {
      const message = email()
      await sendThroughOutbox(container, relay([down]).transport, message)
      const always = relay(Array.from({ length: OUTBOX_MAX_ATTEMPTS }, () => down))
      let at = Date.now()
      for (let n = 1; n < OUTBOX_MAX_ATTEMPTS; n += 1) {
        at += 7 * 60 * 60 * 1000
        await flushOutbox(container, always.transport, new Date(at))
      }
      expect(await rowOf(message.idempotencyKey)).toMatchObject({
        status: "failed",
        attempts: OUTBOX_MAX_ATTEMPTS,
        payload_encrypted: null,
      })
    })

    it("lets two runs claim each due row once, and holds it for the lease", async () => {
      const now = new Date()
      const keys = [email(), email(), email()].map((message) => message.idempotencyKey)
      for (const [n, key] of keys.entries()) {
        await service.enqueue({
          key,
          email: email({ idempotencyKey: key }),
          now: new Date(now.getTime() - (n + 1) * OUTBOX_LEASE_MS),
        })
      }
      const [a, b] = await Promise.all([service.claimDue(now, 50), service.claimDue(now, 50)])
      const claimed = [...a, ...b].map((row) => row.email.idempotencyKey)
      expect(claimed.filter((key) => keys.includes(key)).sort()).toEqual([...keys].sort())
      // Held: a third run now finds none of them
      const third = await service.claimDue(now, 50)
      expect(third.filter((row) => keys.includes(row.email.idempotencyKey))).toEqual([])
    })

    it("fails a row whose message will not open, and claims the rest of the batch", async () => {
      const now = new Date()
      const before = new Date(now.getTime() - 2 * OUTBOX_LEASE_MS)
      const broken = email()
      const good = email()
      await service.enqueue({ key: broken.idempotencyKey, email: broken, now: before })
      await service.enqueue({ key: good.idempotencyKey, email: good, now: before })
      const brokenRow = await rowOf(broken.idempotencyKey)
      if (!brokenRow) {
        throw new Error("row not written")
      }
      await service.updateEmailOutboxes({ id: brokenRow.id, payload_encrypted: "damaged" })
      const claimed = await service.claimDue(now, 50)
      const ids = claimed.map((row) => row.email.idempotencyKey)
      expect(ids).toContain(good.idempotencyKey)
      expect(ids).not.toContain(broken.idempotencyKey)
      expect(await rowOf(broken.idempotencyKey)).toMatchObject({
        status: "failed",
        last_error: "decrypt_failed",
        payload_encrypted: null,
      })
    })
  },
})
