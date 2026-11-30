import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { EMAIL_CREDITS_PATHS, EMAIL_PACK_DEFAULT } from "@qticaret/types/control-plane"
import { fakeSes } from "../../src/lib/email-relay/env"
import { ensureSigningKey, signedGet, signedPost } from "../helpers/fleet"
import { mail, mailShop, relayEnv, sendAs } from "../helpers/email"
import type { MailShop } from "../helpers/email"
import { anyStatus, makeMember } from "../helpers/staff"
import type { Answer, HttpClient, Member } from "../helpers/staff"
import { auditRows, client, proved } from "../helpers/tenants"

jest.setTimeout(240 * 1000)

relayEnv()

interface Credits {
  plan_balance: number
  plan_allowance: number
  purchased_balance: number
  used_this_month: number
  transactional_this_month: number
  packs: { id: string }[]
  pending_order: { id: string } | null
}

/**
 * docs/27 M2: marketing e-mail credits. The month's allowance comes from
 * the package (`email_marketing_monthly`); the relay takes one credit per
 * marketing message, once per key, and refuses with `credits_exhausted`
 * when none is left; transactional never takes one and never stops. A
 * pack is asked for on the AI credits' request path and, marked paid by
 * staff (audited), adds bought credits.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const call = client(http)
    let owner: Member

    beforeAll(async () => {
      owner = await makeMember(http, getContainer(), "owner")
      await ensureSigningKey(getContainer())
    })

    const creditsOf = async (shop: MailShop): Promise<Credits> => {
      const path = EMAIL_CREDITS_PATHS.credits
      const answer = await http.get(path, {
        ...anyStatus,
        headers: signedGet(path, shop.id, shop.signer),
      })
      expect(answer.status).toBe(200)
      return answer.data as unknown as Credits
    }

    const orderAs = (shop: MailShop, packId: string): Promise<Answer> => {
      const path = EMAIL_CREDITS_PATHS.orders
      const raw = JSON.stringify({ pack_id: packId, requested_by: "user_01owner" })
      return http.post(path, raw, {
        ...anyStatus,
        headers: signedPost(path, shop.id, shop.signer, raw),
      })
    }

    const marketing = (shop: MailShop, key?: string) =>
      mail(shop, {
        stream: "marketing",
        from: { email: `kampanya@news.${shop.domain}`, name: "M" },
        ...(key === undefined ? {} : { idempotency_key: key }),
      })

    it("grants the month's allowance and takes one credit per marketing message", async () => {
      const shop = await mailShop(http, getContainer(), owner, { marketing: 3 })
      expect(await creditsOf(shop)).toMatchObject({
        plan_balance: 3,
        plan_allowance: 3,
        purchased_balance: 0,
        used_this_month: 0,
        packs: [EMAIL_PACK_DEFAULT],
        pending_order: null,
      })
      for (let i = 0; i < 3; i += 1) {
        expect((await sendAs(http, shop, marketing(shop))).status).toBe(200)
      }
      const before = fakeSes().sent.length
      const refused = await sendAs(http, shop, marketing(shop))
      expect([refused.status, refused.data.message]).toEqual([402, "email_relay.credits_exhausted"])
      expect(fakeSes().sent.length).toBe(before)
      expect(await creditsOf(shop)).toMatchObject({ plan_balance: 0, used_this_month: 3 })
    })

    it("takes once for a retried key", async () => {
      const shop = await mailShop(http, getContainer(), owner, { marketing: 5 })
      const body = marketing(shop, `campaign:${shop.id}:retry`)
      const first = await sendAs(http, shop, body)
      const again = await sendAs(http, shop, body)
      expect([first.status, again.status]).toEqual([200, 200])
      expect(again.data.message_id).toBe(first.data.message_id)
      expect(await creditsOf(shop)).toMatchObject({ plan_balance: 4, used_this_month: 1 })
    })

    it("gives the credit back when SES fails, and the retry takes it once", async () => {
      const shop = await mailShop(http, getContainer(), owner, { marketing: 2 })
      const body = marketing(shop)
      fakeSes().failNext("send", "MessageRejected", 400)
      expect((await sendAs(http, shop, body)).status).toBe(503)
      expect((await creditsOf(shop)).plan_balance).toBe(2)
      expect((await sendAs(http, shop, body)).status).toBe(200)
      expect((await creditsOf(shop)).plan_balance).toBe(1)
    })

    it("keeps the credit and marks the key uncertain when SES's answer is unknown", async () => {
      const shop = await mailShop(http, getContainer(), owner, { marketing: 2 })
      const body = marketing(shop)
      const before = fakeSes().sent.length
      fakeSes().failNext("send", "TimeoutError")
      const first = await sendAs(http, shop, body)
      expect([first.status, first.data.message]).toEqual([409, "email_relay.uncertain"])
      expect((await creditsOf(shop)).plan_balance).toBe(1)
      const again = await sendAs(http, shop, body)
      expect([again.status, again.data.message]).toEqual([409, "email_relay.uncertain"])
      expect((await creditsOf(shop)).plan_balance).toBe(1)
      expect(fakeSes().sent.length).toBe(before)
    })

    it("sends transactional without credits, counting it for fair use", async () => {
      const shop = await mailShop(http, getContainer(), owner, { marketing: 0 })
      expect((await sendAs(http, shop, marketing(shop))).status).toBe(402)
      expect((await sendAs(http, shop, mail(shop))).status).toBe(200)
      expect((await sendAs(http, shop, mail(shop))).status).toBe(200)
      expect(await creditsOf(shop)).toMatchObject({
        plan_balance: 0,
        used_this_month: 0,
        transactional_this_month: 2,
      })
    })

    it("adds a paid pack's credits once, through the AI requests' path, audited", async () => {
      const shop = await mailShop(http, getContainer(), owner, { marketing: 0 })
      expect((await orderAs(shop, "email_nothing")).status).toBe(404)
      const ordered = await orderAs(shop, EMAIL_PACK_DEFAULT.id)
      expect(ordered.status).toBe(201)
      const order = (ordered.data as { order: { id: string } }).order
      expect((await orderAs(shop, EMAIL_PACK_DEFAULT.id)).data).toMatchObject({
        message: "cp.ai_credit_order_pending",
      })
      expect((await creditsOf(shop)).pending_order).toMatchObject({ id: order.id })

      const O = `/admin/cp/ai/orders/${order.id}`
      const paidBody = { method: "bank_transfer", reference: "EFT 3011-0001" }
      const paid = await call.post(`${O}/paid`, paidBody, owner, await proved(http, owner))
      const twice = await call.post(`${O}/paid`, paidBody, owner, await proved(http, owner))
      expect(paid.data).toMatchObject({ applied: true, order: { product: "email_marketing" } })
      expect(twice.data).toMatchObject({ applied: false })
      expect(await creditsOf(shop)).toMatchObject({
        purchased_balance: EMAIL_PACK_DEFAULT.credits,
        pending_order: null,
      })
      expect((await sendAs(http, shop, marketing(shop))).status).toBe(200)
      expect((await creditsOf(shop)).purchased_balance).toBe(EMAIL_PACK_DEFAULT.credits - 1)
      const audit = await auditRows(getContainer(), {
        action: "POST /admin/cp/ai/orders/:id/paid",
        resource_id: order.id,
        outcome: 200,
      })
      expect(audit.length).toBeGreaterThanOrEqual(1)
    })
  },
})
