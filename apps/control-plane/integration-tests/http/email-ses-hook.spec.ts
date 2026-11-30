import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { sesTenantName } from "../../src/lib/email-relay/ses-api"
import { ensureSigningKey } from "../helpers/fleet"
import {
  CERT_URL,
  mail,
  mailShop,
  relayEnv,
  sendAs,
  senderAs,
  snsNotification,
  snsSigner,
} from "../helpers/email"
import { anyStatus, makeMember } from "../helpers/staff"
import type { Answer, HttpClient, Member } from "../helpers/staff"

jest.setTimeout(240 * 1000)

relayEnv()

const HOOK = "/hooks/ses"

/**
 * docs/27 M1: SES's events reach the control plane through SNS. Nothing is
 * read before the message's signature (AWS's certificate address only, a
 * throwaway one served here), its topic and its age pass. A permanent bounce
 * suppresses the address for that shop alone; the tenant's status event
 * pauses its sending and resumes it.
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
      // AWS's certificate address answered here; anything else goes out as it would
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

    const post = (body: unknown): Promise<Answer<{ message?: string }>> =>
      http.post(HOOK, JSON.stringify(body), {
        ...anyStatus,
        headers: { "content-type": "application/json" },
      })

    const bounce = (tenantId: string, address: string) => ({
      eventType: "Bounce",
      mail: { tags: { shop_id: [tenantId] } },
      bounce: { bounceType: "Permanent", bouncedRecipients: [{ emailAddress: address }] },
    })

    it("suppresses a permanently bounced address for that shop only", async () => {
      const shop = await mailShop(http, getContainer(), owner)
      const other = await mailShop(http, getContainer(), owner)
      const address = `geri-donen-${shop.id.toLowerCase()}@example.org`

      const answer = await post(snsNotification(signer, bounce(shop.id, address)))
      expect(answer.status).toBe(200)

      const refused = await sendAs(http, shop, mail(shop, { to: address }))
      expect([refused.status, refused.data.message]).toEqual([409, "email_relay.suppressed"])
      // Case does not matter: the address is kept as its keyed hash, lower-cased
      const upper = await sendAs(http, shop, mail(shop, { to: address.toUpperCase() }))
      expect(upper.data.message).toBe("email_relay.suppressed")
      expect((await sendAs(http, other, mail(other, { to: address }))).status).toBe(200)
    })

    it("refuses a bad signature, a foreign topic, an old message and a foreign certificate", async () => {
      const shop = await mailShop(http, getContainer(), owner)
      const address = `korunan-${shop.id.toLowerCase()}@example.org`
      const event = bounce(shop.id, address)
      const good = snsNotification(signer, event)
      const tampered = { ...good, Message: JSON.stringify(bounce(shop.id, `x${address}`)) }
      const cases = [
        tampered,
        snsNotification(signer, event, { TopicArn: "arn:aws:sns:eu-central-1:111111111111:other" }),
        snsNotification(signer, event, {
          Timestamp: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
        }),
        snsNotification(signer, event, { SigningCertURL: "https://example.com/cert.pem" }),
        { Type: "Notification" },
      ]
      for (const body of cases) {
        const answer = await post(body)
        expect([answer.status, answer.data.message]).toEqual([403, "errors.refused"])
      }
      // Nothing was suppressed by any of them
      expect((await sendAs(http, shop, mail(shop, { to: address }))).status).toBe(200)
    })

    it("pauses the shop's sending on SES's status event, and resumes it", async () => {
      const shop = await mailShop(http, getContainer(), owner)
      const status = (type: string) => ({
        source: "aws.ses",
        "detail-type": type,
        resources: [`arn:aws:ses:eu-central-1:000000000000:tenant/${sesTenantName(shop.id)}/t1`],
        detail: { data: { origin: "SES", record: { cause: "bounce rate" } } },
      })

      const disabled = snsNotification(signer, status("Sending Status Disabled"))
      expect((await post(disabled)).status).toBe(200)
      expect((await senderAs(http, shop)).data).toMatchObject({ sender: { status: "paused" } })
      const paused = await sendAs(http, shop, mail(shop))
      expect([paused.status, paused.data.message]).toEqual([423, "email_relay.paused"])

      expect((await post(snsNotification(signer, status("Sending Status Enabled")))).status).toBe(
        200
      )
      // The same disabling message replayed within its hour is answered and not applied
      expect((await post(disabled)).status).toBe(200)
      expect((await senderAs(http, shop)).data).toMatchObject({ sender: { status: "verified" } })
      expect((await sendAs(http, shop, mail(shop))).status).toBe(200)
    })
  },
})
