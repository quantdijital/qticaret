import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { WARMUP_DONE_SENT } from "../../src/lib/email-relay/warmup"
import { Migration20261201170000 } from "../../src/modules/email-sending/migrations/Migration20261201170000"
import { fakeSes } from "../../src/lib/email-relay/env"
import { emailSendingIn } from "../../src/workflows/modules"
import { pgOf } from "../helpers/ai-credits"
import { ensureSigningKey } from "../helpers/fleet"
import {
  CERT_URL,
  mail,
  mailShop,
  relayEnv,
  sendAs,
  snsNotification,
  snsSigner,
} from "../helpers/email"
import type { MailShop } from "../helpers/email"
import { anyStatus, makeMember } from "../helpers/staff"
import type { Answer, HttpClient, Member } from "../helpers/staff"
import { auditRows } from "../helpers/tenants"

jest.setTimeout(240 * 1000)

relayEnv()

/**
 * docs/27 relay hardening. A send whose SES answer never came is marked
 * uncertain: the shop hears the final `uncertain`, now and after the stale
 * line, never a second e-mail; an SES event for it (its `relay_message`
 * tag) settles it with SES's id. A new shop's marketing waits for its
 * warm-up's day limit (`warmup_cap`), transactional never does; the staff
 * set a shop's own limit, audited.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let owner: Member
    const signer = snsSigner()
    const realFetch = globalThis.fetch

    beforeAll(async () => {
      owner = await makeMember(http, getContainer(), "owner")
      await ensureSigningKey(getContainer())
      jest.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
        const url = input instanceof Request ? input.url : String(input)
        return url === CERT_URL
          ? Promise.resolve(new Response(signer.pem, { status: 200 }))
          : realFetch(input, init)
      })
    })

    afterAll(() => {
      jest.restoreAllMocks()
    })

    const claimOf = async (shop: MailShop, key: string) => {
      const [row] = await emailSendingIn(getContainer()).listEmailRelayMessages(
        { tenant_id: shop.id, idempotency_key: key },
        { take: 1 }
      )
      return row
    }

    it("answers uncertain for an unknown send, before and after the stale line", async () => {
      const shop = await mailShop(http, getContainer(), owner)
      const body = mail(shop)
      const before = fakeSes().sent.length
      fakeSes().failNext("send", "TimeoutError")
      const first = await sendAs(http, shop, body)
      expect([first.status, first.data.message]).toEqual([409, "email_relay.uncertain"])
      expect((await claimOf(shop, body.idempotency_key))?.uncertain_at).toBeTruthy()

      const again = await sendAs(http, shop, body)
      expect([again.status, again.data.message]).toEqual([409, "email_relay.uncertain"])
      // Long past the stale line, the key is still not taken again
      const later = await emailSendingIn(getContainer()).claimMessage({
        tenantId: shop.id,
        key: body.idempotency_key,
        stream: "transactional",
        now: new Date(Date.now() + 60 * 60 * 1000),
      })
      expect(later).toEqual({ kind: "uncertain" })
      expect(fakeSes().sent.length).toBe(before)
    })

    it("never lets go a claim handed to SES, even unmarked uncertain (review DÜŞÜK-2)", async () => {
      const shop = await mailShop(http, getContainer(), owner)
      const sending = emailSendingIn(getContainer())
      const key = `handed:${shop.id}`
      const now = new Date()
      const claim = await sending.claimMessage({ tenantId: shop.id, key, stream: "marketing", now })
      expect(claim.kind).toBe("claimed")
      await sending.markSending(claim.kind === "claimed" ? claim.id : "", now)
      expect(
        await sending.claimMessage({ tenantId: shop.id, key, stream: "marketing", now })
      ).toEqual({ kind: "in_flight" })
      const later = new Date(now.getTime() + 60 * 60 * 1000)
      expect(
        await sending.claimMessage({ tenantId: shop.id, key, stream: "marketing", now: later })
      ).toEqual({ kind: "uncertain" })
    })

    it("fills a sending shop's warm-up on migration, once (review ORTA-1)", async () => {
      const shop = await mailShop(http, getContainer(), owner)
      const pg = pgOf(getContainer())
      await pg.raw(
        `UPDATE email_sender SET warmup_started_at = NULL, warmup_sent = 0,
            created_at = now() - interval '90 days' WHERE tenant_id = ?`,
        [shop.id]
      )
      const migration = new Migration20261201170000({} as never, {} as never)
      await migration.up()
      const fills = ([...migration.getQueries()] as string[]).filter((sql) =>
        sql.trim().startsWith("update")
      )
      expect(fills).toHaveLength(2)
      for (const sql of fills) {
        await pg.raw(sql)
      }
      const read = async () =>
        (
          await pg.raw(
            `SELECT warmup_started_at, warmup_sent FROM email_sender WHERE tenant_id = ?`,
            [shop.id]
          )
        ).rows[0] as { warmup_started_at: Date | null; warmup_sent: number }
      const filled = await read()
      expect(filled.warmup_started_at).toBeTruthy()
      expect(filled.warmup_sent).toBe(WARMUP_DONE_SENT)
      // Run again: nothing more changes
      await pg.raw(`UPDATE email_sender SET warmup_sent = 5 WHERE tenant_id = ?`, [shop.id])
      for (const sql of fills) {
        await pg.raw(sql)
      }
      expect((await read()).warmup_sent).toBe(5)
    })

    it("settles an uncertain send from SES's event for it", async () => {
      const shop = await mailShop(http, getContainer(), owner)
      const body = mail(shop)
      fakeSes().failNext("send", "InternalServiceErrorException", 500)
      expect((await sendAs(http, shop, body)).data.message).toBe("email_relay.uncertain")
      const claim = await claimOf(shop, body.idempotency_key)
      expect(claim).toBeTruthy()

      const event = {
        eventType: "Delivery",
        mail: {
          messageId: "0107019-ses-taken-000000",
          tags: { shop_id: [shop.id], stream: ["transactional"], relay_message: [claim?.id] },
        },
      }
      const answer: Answer = await http.post(
        "/hooks/ses",
        JSON.stringify(snsNotification(signer, event)),
        {
          ...anyStatus,
          headers: { "content-type": "application/json" },
        }
      )
      expect(answer.status).toBe(200)

      const settled = await claimOf(shop, body.idempotency_key)
      expect(settled).toMatchObject({
        ses_message_id: "0107019-ses-taken-000000",
        uncertain_at: null,
      })
      const retry = await sendAs(http, shop, body)
      expect([retry.status, retry.data.message_id]).toEqual([200, "0107019-ses-taken-000000"])
    })

    it("tags every relayed send with its claim", async () => {
      const shop = await mailShop(http, getContainer(), owner)
      const body = mail(shop)
      const before = fakeSes().sent.length
      expect((await sendAs(http, shop, body)).status).toBe(200)
      const claim = await claimOf(shop, body.idempotency_key)
      expect(fakeSes().sent.slice(before)[0]?.tags).toMatchObject({ relay_message: claim?.id })
    })

    it("holds a new shop's marketing to its warm-up limit, never its transactional", async () => {
      const shop = await mailShop(http, getContainer(), owner)
      const W = `/admin/cp/tenants/${shop.id}/email-warmup`
      const view = await http.get(W, { ...anyStatus, headers: owner.headers })
      expect(view.status).toBe(200)
      expect(view.data).toMatchObject({ warmup: { day: 1, limit_today: 200, override: null } })

      const set = await http.post(W, { limit: 1 }, { ...anyStatus, headers: owner.headers })
      expect(set.status).toBe(200)
      expect(set.data).toMatchObject({ warmup: { override: 1, limit_today: 1 } })
      expect(
        (await http.post(W, { limit: -1 }, { ...anyStatus, headers: owner.headers })).status
      ).toBe(400)

      const campaign = (index: number) =>
        mail(shop, {
          stream: "marketing",
          template: "marketing_campaign",
          idempotency_key: `campaign:${shop.id}:${String(index)}`,
          from: { email: `kampanya@news.${shop.domain}`, name: "M" },
        })
      expect((await sendAs(http, shop, campaign(1))).status).toBe(200)
      const held = await sendAs(http, shop, campaign(2))
      expect([held.status, held.data.message]).toEqual([429, "email_relay.warmup_cap"])
      expect((await sendAs(http, shop, mail(shop))).status).toBe(200)
      expect((await sendAs(http, shop, mail(shop))).status).toBe(200)

      // The first sent message started the ramp; back to it, the limit is the step's
      const back = await http.post(W, { limit: null }, { ...anyStatus, headers: owner.headers })
      expect(back.data).toMatchObject({ warmup: { override: null, day: 1, limit_today: 200 } })
      expect(
        (back.data as { warmup: { started_at: string | null } }).warmup.started_at
      ).toBeTruthy()

      const audit = await auditRows(getContainer(), {
        action: "POST /admin/cp/tenants/:id/email-warmup",
        resource_id: shop.id,
      })
      expect(audit.map((row) => row.outcome).sort()).toEqual([200, 200, 400])
    })
  },
})
