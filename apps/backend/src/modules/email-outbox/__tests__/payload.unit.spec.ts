import { randomBytes } from "node:crypto"
import type { OutgoingEmail } from "../../../lib/messaging/email/transports"
import { openPayload, openRows, sealPayload } from "../payload"

const KEY = randomBytes(32)
const OTHER_KEY = randomBytes(32)

const EMAIL: OutgoingEmail = {
  idempotencyKey: "order_placed:email:order_1",
  template: "order_placed",
  from: { email: "siparis@shop.com.tr", name: "Shop" },
  to: "ayse@example.com",
  replyTo: null,
  subject: "Siparişiniz alındı",
  html: "<p>Merhaba</p>",
  text: "Merhaba",
}

describe("outbox payload (review: one unreadable row must not block the batch)", () => {
  it("opens what it sealed", () => {
    expect(openPayload(sealPayload(EMAIL, KEY), KEY)).toEqual(EMAIL)
  })

  it("reads a row sealed with another key, or damaged, as unopenable", () => {
    expect(openPayload(sealPayload(EMAIL, OTHER_KEY), KEY)).toBeNull()
    expect(openPayload("not-a-sealed-value", KEY)).toBeNull()
  })

  it("opens the good rows of a batch and names the broken ones, skipping settled rows", () => {
    const rows = [
      { id: "emout_1", attempts: 0, payload_encrypted: sealPayload(EMAIL, KEY) },
      { id: "emout_2", attempts: 3, payload_encrypted: sealPayload(EMAIL, OTHER_KEY) },
      { id: "emout_3", attempts: 1, payload_encrypted: null },
      { id: "emout_4", attempts: 2, payload_encrypted: sealPayload(EMAIL, KEY) },
    ]
    const { opened, broken } = openRows(rows, KEY)
    expect(opened.map((row) => [row.id, row.attempts])).toEqual([
      ["emout_1", 0],
      ["emout_4", 2],
    ])
    expect(opened[0]?.email).toEqual(EMAIL)
    expect(broken.map((row) => row.id)).toEqual(["emout_2"])
  })
})
