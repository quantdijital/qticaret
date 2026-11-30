import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { EMAIL_RELAY_CONTENT_MAX_BYTES } from "@qticaret/types/control-plane"
import { fakeSes } from "../../src/lib/email-relay/env"
import { ensureSigningKey } from "../helpers/fleet"
import { mail, mailShop, relayEnv, sendAs, senderAs } from "../helpers/email"
import { makeMember } from "../helpers/staff"
import type { HttpClient, Member } from "../helpers/staff"

jest.setTimeout(240 * 1000)

relayEnv()

/**
 * docs/27 M1, adr/0090 §3: a shop sends its e-mail through the control
 * plane's relay, signed with its own key, under its own SES tenant (the
 * fake SES here). Only its verified domain may be the From; the same key
 * sends once; the day's cap holds; content over the limit is refused; a
 * failed SES call gives the key back for the shop's retry.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let owner: Member

    beforeAll(async () => {
      owner = await makeMember(http, getContainer(), "owner")
      await ensureSigningKey(getContainer())
    })

    it("shows the shop its records while DNS waits, and sends nothing until verified", async () => {
      const shop = await mailShop(http, getContainer(), owner, { verified: false })
      const sender = await senderAs(http, shop)
      expect(sender.status).toBe(200)
      expect(sender.data).toMatchObject({ sender: { domain: shop.domain, status: "pending_dns" } })
      const { records } = (sender.data as { sender: { records: { purpose: string }[] } }).sender
      expect(records.map((record) => record.purpose)).toEqual([
        "dkim",
        "dkim",
        "dkim",
        "mail_from_mx",
        "mail_from_spf",
        "dmarc",
      ])
      const early = await sendAs(http, shop, mail(shop))
      expect([early.status, early.data.message]).toEqual([409, "email_relay.sender_not_ready"])
    })

    it("sends from the shop's own domain once per key, under its tenant and stream", async () => {
      const shop = await mailShop(http, getContainer(), owner)
      expect((await senderAs(http, shop)).data).toMatchObject({ sender: { status: "verified" } })
      const body = mail(shop, {
        stream: "marketing",
        from: { email: `kampanya@news.${shop.domain}`, name: "M" },
      })
      const before = fakeSes().sent.length

      const first = await sendAs(http, shop, body)
      expect(first.status).toBe(200)
      const again = await sendAs(http, shop, body)
      expect([again.status, again.data.message_id]).toEqual([200, first.data.message_id])

      const sent = fakeSes().sent.slice(before)
      expect(sent).toHaveLength(1)
      expect(sent[0]).toMatchObject({
        to: body.to,
        configurationSet: "marketing",
        tags: { shop_id: shop.id, stream: "marketing", template: "order_placed" },
      })
      expect(sent[0]?.tenantName).toContain(shop.id.replace(/[^A-Za-z0-9_-]/g, "-"))
    })

    it("refuses a From on another domain, even one ending the same way", async () => {
      const shop = await mailShop(http, getContainer(), owner)
      for (const email of ["x@baska.example.com", `x@evil${shop.domain}`]) {
        const answer = await sendAs(http, shop, mail(shop, { from: { email, name: "X" } }))
        expect([answer.status, answer.data.message]).toEqual([
          403,
          "email_relay.domain_not_allowed",
        ])
      }
    })

    it("refuses content over the limit, and a body over the parser's", async () => {
      const shop = await mailShop(http, getContainer(), owner)
      const html = `<p>${"a".repeat(EMAIL_RELAY_CONTENT_MAX_BYTES)}</p>`
      const over = await sendAs(http, shop, mail(shop, { html }))
      expect([over.status, over.data.message]).toEqual([400, "email_relay.invalid"])
      const huge = await sendAs(http, shop, mail(shop, { html: `${html}${html}` }))
      expect(huge.status).toBe(413)
    })

    it("refuses a request without the shop's signature", async () => {
      const shop = await mailShop(http, getContainer(), owner)
      const other = await mailShop(http, getContainer(), owner)
      const forged = await sendAs(http, { ...shop, signer: other.signer }, mail(shop))
      expect(forged.status).toBe(401)
    })

    it("gives the key back when SES fails, so the shop's retry sends it", async () => {
      const shop = await mailShop(http, getContainer(), owner)
      const body = mail(shop)
      fakeSes().failNext("send", "MessageRejected", 400)
      const failed = await sendAs(http, shop, body)
      expect([failed.status, failed.data.message]).toEqual([503, "email_relay.unavailable"])
      const retried = await sendAs(http, shop, body)
      expect(retried.status).toBe(200)
    })

    it("holds the day's cap per shop", async () => {
      const shop = await mailShop(http, getContainer(), owner)
      process.env["CP_EMAIL_DAILY_CAP"] = "2"
      try {
        expect((await sendAs(http, shop, mail(shop))).status).toBe(200)
        expect((await sendAs(http, shop, mail(shop))).status).toBe(200)
        const third = await sendAs(http, shop, mail(shop))
        expect([third.status, third.data.message]).toEqual([429, "email_relay.daily_cap"])
      } finally {
        process.env["CP_EMAIL_DAILY_CAP"] = "1000"
      }
    })
  },
})
