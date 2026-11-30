import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { EMAIL_FORWARDING_PATHS } from "@qticaret/types/control-plane"
import type { EmailForwardingAction, EmailForwardingView } from "@qticaret/types/control-plane"
import { forgetForwarding } from "../../src/lib/email-forwarding/forget"
import { FORWARD_AUTO_OFF_AT } from "../../src/lib/email-forwarding/stops"
import { useMxResolver } from "../../src/lib/email-forwarding/view"
import { fakeSes } from "../../src/lib/email-relay/env"
import { emailSendingIn } from "../../src/workflows/modules"
import { ensureSigningKey, signedGet, signedPost } from "../helpers/fleet"
import { CERT_URL, mailShop, relayEnv, snsNotification, snsSigner, TOPIC } from "../helpers/email"
import type { MailShop } from "../helpers/email"
import { anyStatus, makeMember } from "../helpers/staff"
import type { Answer, HttpClient, Member } from "../helpers/staff"

jest.setTimeout(240 * 1000)

relayEnv()
process.env["SES_INBOUND_TOPIC_ARNS"] = TOPIC
process.env["SES_INBOUND_BUCKET"] = "qt-inbound-test"

const PATH = EMAIL_FORWARDING_PATHS.forwarding
const EVENTS = "/hooks/ses"
const SES_INBOUND = "inbound-smtp.eu-central-1.amazonaws.com"
const FORWARDING_TENANT = "qt-forwarding"

/**
 * PR #582 security review: the forwarding tenant shared by every shop.
 * O-1: SES keeps no list of its own for it; a forward's complaint or
 * permanent bounce stops that shop's target alone. O-2: too many in a day
 * turn that shop's forwarding off. D-3: a code e-mail sent while
 * forwarding is off leaves no association. D-4: the tenant the identity
 * went to is saved. O-3: the shop's forwarding records go for good.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let owner: Member
    const signer = snsSigner()
    const realFetch = globalThis.fetch
    const mx = new Map<string, string[]>()

    beforeAll(async () => {
      owner = await makeMember(http, getContainer(), "owner")
      await ensureSigningKey(getContainer())
      jest.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
        const url = input instanceof Request ? input.url : String(input)
        return url === CERT_URL
          ? Promise.resolve(new Response(signer.pem, { status: 200 }))
          : realFetch(input, init)
      })
      useMxResolver((domain) =>
        Promise.resolve((mx.get(domain) ?? []).map((exchange) => ({ exchange, priority: 10 })))
      )
    })

    afterAll(() => {
      useMxResolver(undefined)
      jest.restoreAllMocks()
    })

    type ViewAnswer = Answer<EmailForwardingView & { message?: string }>

    const view = (shop: MailShop): Promise<ViewAnswer> =>
      http.get(PATH, { ...anyStatus, headers: signedGet(PATH, shop.id, shop.signer) })

    const change = (shop: MailShop, action: EmailForwardingAction): Promise<ViewAnswer> => {
      const raw = JSON.stringify(action)
      return http.post(PATH, raw, {
        ...anyStatus,
        headers: signedPost(PATH, shop.id, shop.signer, raw),
      })
    }

    const lastCodeTo = (address: string): string => {
      const sent = fakeSes()
        .sent.filter((mail) => mail.to === address)
        .at(-1)
      const code = /girin: (\d{6})/.exec(sent?.text ?? "")?.[1]
      if (!code) {
        throw new Error("no code sent")
      }
      return code
    }

    const identityOf = (shop: MailShop) =>
      `${FORWARDING_TENANT}|arn:aws:ses:eu-central-1:000000000000:identity/${shop.domain}`

    /** A shop forwarding `info@` to `target` (verified), forwarding on. */
    async function forwardingShop(target: string): Promise<MailShop> {
      const shop = await mailShop(http, getContainer(), owner)
      mx.set(shop.domain, [SES_INBOUND])
      const added = await change(shop, { action: "add_target", address: target })
      expect(added.status).toBe(200)
      const targetId = added.data.forwarding?.targets[0]?.id ?? ""
      const code = lastCodeTo(target)
      expect(
        (await change(shop, { action: "verify_target", target_id: targetId, code })).status
      ).toBe(200)
      await change(shop, { action: "add_route", local_part: "info", target_id: targetId })
      expect(
        (await change(shop, { action: "set", enabled: true, catch_all_target_id: null })).status
      ).toBe(200)
      return shop
    }

    const forwardEvent = (shop: MailShop, address: string, kind: "Bounce" | "Complaint") => {
      const mail = { tags: { shop_id: [shop.id], stream: ["forwarding"] } }
      const event =
        kind === "Bounce"
          ? {
              eventType: "Bounce",
              mail,
              bounce: { bounceType: "Permanent", bouncedRecipients: [{ emailAddress: address }] },
            }
          : {
              eventType: "Complaint",
              mail,
              complaint: { complainedRecipients: [{ emailAddress: address }] },
            }
      return http.post(EVENTS, JSON.stringify(snsNotification(signer, event)), {
        ...anyStatus,
        headers: { "content-type": "application/json" },
      })
    }

    it("stops the complaining target for that shop alone; SES keeps no list for the tenant (O-1)", async () => {
      const address = `ortak-${String(Date.now())}@gmail.example`
      const a = await forwardingShop(address)
      const b = await forwardingShop(address)
      expect(fakeSes().tenantSuppression.get(FORWARDING_TENANT)).toEqual([])

      expect((await forwardEvent(a, address, "Complaint")).status).toBe(200)
      const stopped = (await view(a)).data.forwarding?.targets[0]
      expect(stopped).toMatchObject({ status: "pending", stopped: "complaint" })
      expect((await view(b)).data.forwarding?.targets[0]).toMatchObject({
        status: "verified",
        stopped: null,
      })
      // No suppression in either shop's own list
      const suppressed = await emailSendingIn(getContainer()).listEmailSuppressions({
        tenant_id: [a.id, b.id],
      })
      expect(suppressed).toHaveLength(0)

      // A new code verifies it again and clears the stop
      const resent = await change(a, { action: "resend_code", target_id: stopped?.id ?? "" })
      expect(resent.status).toBe(200)
      const again = await change(a, {
        action: "verify_target",
        target_id: stopped?.id ?? "",
        code: lastCodeTo(address),
      })
      expect(again.data.forwarding?.targets[0]).toMatchObject({ status: "verified", stopped: null })
    })

    it("turns the shop's forwarding off at the day's complaint limit, the other shop on (O-2)", async () => {
      const a = await forwardingShop(`a-${String(Date.now())}@gmail.example`)
      const b = await forwardingShop(`b-${String(Date.now())}@gmail.example`)
      for (let n = 0; n < FORWARD_AUTO_OFF_AT.complaints; n += 1) {
        await forwardEvent(a, `someone-${String(n)}@mail.example`, "Complaint")
      }
      const off = (await view(a)).data.forwarding
      expect(off).toMatchObject({ enabled: false, auto_off: "complaints" })
      expect(fakeSes().associations.has(identityOf(a))).toBe(false)
      expect((await view(b)).data.forwarding).toMatchObject({ enabled: true, auto_off: null })

      const on = await change(a, { action: "set", enabled: true, catch_all_target_id: null })
      expect(on.data.forwarding).toMatchObject({ enabled: true, auto_off: null })
      expect(fakeSes().associations.has(identityOf(a))).toBe(true)
    })

    it("a code e-mail while forwarding is off leaves no association (D-3); on saves the tenant (D-4)", async () => {
      const shop = await mailShop(http, getContainer(), owner)
      mx.set(shop.domain, [SES_INBOUND])
      const target = `kod-${shop.id.toLowerCase()}@gmail.example`
      expect((await change(shop, { action: "add_target", address: target })).status).toBe(200)
      expect(fakeSes().sent.at(-1)?.tenantName).toBe(FORWARDING_TENANT)
      expect(fakeSes().associations.has(identityOf(shop))).toBe(false)

      // The send refused: the association made for it goes too
      fakeSes().failNext("send")
      const second = `kod2-${shop.id.toLowerCase()}@gmail.example`
      expect((await change(shop, { action: "add_target", address: second })).status).toBe(503)
      expect(fakeSes().associations.has(identityOf(shop))).toBe(false)

      const targetId = (await view(shop)).data.forwarding?.targets[0]?.id ?? ""
      await change(shop, { action: "verify_target", target_id: targetId, code: lastCodeTo(target) })
      await change(shop, { action: "set", enabled: true, catch_all_target_id: null })
      const [row] = await emailSendingIn(getContainer()).listEmailForwardings({
        tenant_id: shop.id,
      })
      expect(row?.ses_tenant_name).toBe(FORWARDING_TENANT)
      await change(shop, { action: "set", enabled: false, catch_all_target_id: null })
      const [offRow] = await emailSendingIn(getContainer()).listEmailForwardings({
        tenant_id: shop.id,
      })
      expect(offRow?.ses_tenant_name).toBeNull()
    })

    it("forgets every forwarding record of the shop, none of another's (O-3)", async () => {
      const a = await forwardingShop(`f-${String(Date.now())}@gmail.example`)
      const b = await forwardingShop(`g-${String(Date.now())}@gmail.example`)
      const sending = emailSendingIn(getContainer())
      await forgetForwarding(sending, a.id)
      const left = async (id: string) =>
        (
          await Promise.all([
            sending.listEmailForwardings({ tenant_id: id }),
            sending.listEmailForwardTargets({ tenant_id: id }),
            sending.listEmailForwardRoutes({ tenant_id: id }),
            sending.listEmailForwardCounters({ tenant_id: id }),
          ])
        ).flat().length
      expect(await left(a.id)).toBe(0)
      expect(await left(b.id)).toBeGreaterThan(0)
    })
  },
})
