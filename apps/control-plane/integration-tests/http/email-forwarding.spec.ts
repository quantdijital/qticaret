import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { EMAIL_FORWARDING_PATHS } from "@qticaret/types/control-plane"
import type { EmailForwardingAction, EmailForwardingView } from "@qticaret/types/control-plane"
import { fakeInboundBucket } from "../../src/lib/email-forwarding/env"
import { useMxResolver } from "../../src/lib/email-forwarding/view"
import { fakeSes } from "../../src/lib/email-relay/env"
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
const HOOK = "/hooks/ses-inbound"
const SES_INBOUND = "inbound-smtp.eu-central-1.amazonaws.com"

/**
 * docs/27 M6: a shop forwards `info@<its domain>` to its owner's own
 * address. Turning it on needs the domain's MX at SES (another provider's
 * MX refuses it); a target is used only after its code is typed back; a
 * received message goes on as the shop ("… via Shop <yonlendirme@…>",
 * Reply-To the sender), never when SES marked it spam, never to an
 * unverified target, once per received message.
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

    /** A shop with `info@` forwarded to a verified target, forwarding on. */
    async function forwardingShop(): Promise<{ shop: MailShop; target: string; targetId: string }> {
      const shop = await mailShop(http, getContainer(), owner)
      mx.set(shop.domain, [SES_INBOUND])
      const target = `sahip-${shop.id.toLowerCase()}@gmail.example`
      const added = await change(shop, { action: "add_target", address: target })
      expect(added.status).toBe(200)
      const targetId = added.data.forwarding?.targets[0]?.id ?? ""
      const verified = await change(shop, {
        action: "verify_target",
        target_id: targetId,
        code: lastCodeTo(target),
      })
      expect(verified.data.forwarding?.targets[0]?.status).toBe("verified")
      expect(
        (await change(shop, { action: "add_route", local_part: "info", target_id: targetId }))
          .status
      ).toBe(200)
      expect(
        (await change(shop, { action: "set", enabled: true, catch_all_target_id: null })).status
      ).toBe(200)
      return { shop, target, targetId }
    }

    let received = 0
    function receive(shop: MailShop, options: { to?: string; spam?: string; sesId?: string } = {}) {
      received += 1
      const key = `inbound/${String(received)}`
      fakeInboundBucket().put(
        "qt-inbound-test",
        key,
        Buffer.from(
          [
            'From: "Ali Veli" <ali@sender.example>',
            `To: ${options.to ?? `info@${shop.domain}`}`,
            "Subject: Sipariş sorusu",
            "DKIM-Signature: v=1; d=sender.example; b=abc",
            "Return-Path: <bounce@sender.example>",
            "",
            "Merhaba",
          ].join("\r\n")
        )
      )
      const event = {
        notificationType: "Received",
        mail: { messageId: options.sesId ?? `ses-${String(received)}` },
        receipt: {
          recipients: [options.to ?? `info@${shop.domain}`],
          spamVerdict: { status: options.spam ?? "PASS" },
          virusVerdict: { status: "PASS" },
          dmarcVerdict: { status: "PASS" },
          action: { type: "S3", bucketName: "qt-inbound-test", objectKey: key },
        },
      }
      return {
        key,
        post: () =>
          http.post(HOOK, JSON.stringify(snsNotification(signer, event)), {
            ...anyStatus,
            headers: { "content-type": "application/json" },
          }),
      }
    }

    it("cannot be turned on while the domain's mail goes to another provider", async () => {
      const shop = await mailShop(http, getContainer(), owner)
      mx.set(shop.domain, ["aspmx.l.google.com"])
      const before = await view(shop)
      expect(before.status).toBe(200)
      expect(before.data.forwarding?.mx.state).toBe("other")
      expect(before.data.forwarding?.mx.records[0]).toMatchObject({
        type: "MX",
        purpose: "inbound_mx",
      })
      const on = await change(shop, { action: "set", enabled: true, catch_all_target_id: null })
      expect([on.status, on.data.message]).toEqual([409, "email_forwarding.mx_other"])
      mx.set(shop.domain, [])
      const missing = await change(shop, {
        action: "set",
        enabled: true,
        catch_all_target_id: null,
      })
      expect(missing.data.message).toBe("email_forwarding.mx_missing")
    })

    it("uses a target only after its code; refuses one on the shop's own domain", async () => {
      const shop = await mailShop(http, getContainer(), owner)
      const own = await change(shop, { action: "add_target", address: `satis@${shop.domain}` })
      expect(own.data.message).toBe("email_forwarding.target_on_domain")
      const address = `kisi-${shop.id.toLowerCase()}@gmail.example`
      const added = await change(shop, { action: "add_target", address })
      const target = added.data.forwarding?.targets[0]
      expect(target?.status).toBe("pending")
      expect(target?.address_masked).toBe("k***@gmail.example")
      expect(JSON.stringify(added.data)).not.toContain(address)
      const wrong = await change(shop, {
        action: "verify_target",
        target_id: target?.id ?? "",
        code: "000000",
      })
      expect(wrong.data.message).toBe("email_forwarding.code_invalid")
      const right = await change(shop, {
        action: "verify_target",
        target_id: target?.id ?? "",
        code: lastCodeTo(address),
      })
      expect(right.data.forwarding?.targets[0]?.status).toBe("verified")
    })

    it("counts wrong codes tried at once one by one (review O2)", async () => {
      const shop = await mailShop(http, getContainer(), owner)
      const address = `yaris-${shop.id.toLowerCase()}@gmail.example`
      const added = await change(shop, { action: "add_target", address })
      const targetId = added.data.forwarding?.targets[0]?.id ?? ""
      const answers = await Promise.all(
        Array.from({ length: 8 }, () =>
          change(shop, { action: "verify_target", target_id: targetId, code: "000000" })
        )
      )
      const messages = answers.map((answer) => answer.data.message)
      expect(
        messages.filter((message) => message === "email_forwarding.code_invalid")
      ).toHaveLength(5)
      expect(
        messages.filter((message) => message === "email_forwarding.code_attempts")
      ).toHaveLength(3)
      const right = await change(shop, {
        action: "verify_target",
        target_id: targetId,
        code: lastCodeTo(address),
      })
      expect(right.data.message).toBe("email_forwarding.code_attempts")
    })

    it("sends an address five codes a day, removed and added again or not (review O1)", async () => {
      const shop = await mailShop(http, getContainer(), owner)
      const address = `tekrar-${shop.id.toLowerCase()}@gmail.example`
      for (let round = 0; round < 5; round += 1) {
        const added = await change(shop, { action: "add_target", address })
        expect(added.status).toBe(200)
        const targetId = added.data.forwarding?.targets[0]?.id ?? ""
        expect((await change(shop, { action: "remove_target", target_id: targetId })).status).toBe(
          200
        )
      }
      const sixth = await change(shop, { action: "add_target", address })
      expect([sixth.status, sixth.data.message]).toEqual([429, "email_forwarding.code_limit"])
      expect(fakeSes().sent.filter((mail) => mail.to === address)).toHaveLength(5)
    })

    it("forwards as the shop with the sender in Reply-To, then deletes the message", async () => {
      const { shop, target } = await forwardingShop()
      const before = fakeSes().sentRaw.length
      const message = receive(shop)
      expect((await message.post()).status).toBe(200)
      const sent = fakeSes().sentRaw.slice(before)
      expect(sent).toHaveLength(1)
      const text = sent[0]?.raw.toString("utf8") ?? ""
      expect(sent[0]?.to).toBe(target)
      expect(text).toMatch(
        new RegExp(`^From: .+ <yonlendirme@${shop.domain.replace(/\./g, "\\.")}>`)
      )
      expect(text).toContain("Reply-To: ali@sender.example")
      expect(text).not.toContain("DKIM-Signature")
      expect(text).not.toContain("Return-Path")
      expect(fakeInboundBucket().objects.has(`qt-inbound-test/${message.key}`)).toBe(false)
      expect((await view(shop)).data.forwarding?.forwarded_today).toBe(1)
    })

    it("forwards from the platform's forwarding tenant, its identity on it only while on (O5)", async () => {
      const { shop } = await forwardingShop()
      const identity = `qt-forwarding|arn:aws:ses:eu-central-1:000000000000:identity/${shop.domain}`
      expect(fakeSes().associations.has(identity)).toBe(true)
      expect(fakeSes().sent.at(-1)?.tenantName).toBe("qt-forwarding")
      const before = fakeSes().sentRaw.length
      expect((await receive(shop).post()).status).toBe(200)
      expect(
        fakeSes()
          .sentRaw.slice(before)
          .map((mail) => mail.tenantName)
      ).toEqual(["qt-forwarding"])
      const off = await change(shop, { action: "set", enabled: false, catch_all_target_id: null })
      expect(off.status).toBe(200)
      expect(fakeSes().associations.has(identity)).toBe(false)
    })

    it("drops spam, skips an unrouted or unverified address, and forwards a repeat once", async () => {
      const { shop } = await forwardingShop()
      const pending = `yeni-${shop.id.toLowerCase()}@gmail.example`
      const added = await change(shop, { action: "add_target", address: pending })
      const pendingId = added.data.forwarding?.targets.find((t) => t.status === "pending")?.id ?? ""
      await change(shop, { action: "add_route", local_part: "satis", target_id: pendingId })
      const before = fakeSes().sentRaw.length

      expect((await receive(shop, { spam: "FAIL" }).post()).status).toBe(200)
      expect((await receive(shop, { to: `satis@${shop.domain}` }).post()).status).toBe(200)
      expect((await receive(shop, { to: `kimse@${shop.domain}` }).post()).status).toBe(200)
      expect(fakeSes().sentRaw.length).toBe(before)

      await receive(shop, { sesId: "ses-repeat" }).post()
      await receive(shop, { sesId: "ses-repeat" }).post()
      expect(fakeSes().sentRaw.length).toBe(before + 1)
    })

    it("refuses an unsigned notification", async () => {
      const answer = await http.post(HOOK, JSON.stringify({ Type: "Notification" }), {
        ...anyStatus,
        headers: { "content-type": "application/json" },
      })
      expect(answer.status).toBe(403)
    })
  },
})
