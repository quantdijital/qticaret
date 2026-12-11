import { createHmac, randomBytes, randomUUID } from "node:crypto"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { parsePublicKeys, verifyDocument } from "@qticaret/server-kit"
import { RESEND_REPORT_PATH, RESEND_REPORT_PURPOSE } from "@qticaret/types/control-plane"
import { publishedKeys } from "../../src/lib/vault/signing"
import { TENANTS_MODULE } from "../../src/modules/tenants"
import type TenantsModuleService from "../../src/modules/tenants/service"
import { ensureSigningKey } from "../helpers/fleet"
import { anyStatus, makeMember } from "../helpers/staff"
import type { Answer, HttpClient, Member } from "../helpers/staff"
import { makeTenant } from "../helpers/tenants"

jest.setTimeout(240 * 1000)

const HOOK = "/hooks/resend"
const SECRET = `whsec_${randomBytes(24).toString("base64")}`
// A shop's internal address as the test environment's push policy allows it
// (this machine, the local provisioner's ports); never listened on, `fetch` answers
const SHOP_BASE = "http://localhost:9271"

process.env["RESEND_WEBHOOK_SECRET"] = SECRET

const sign = (id: string, timestamp: string, body: string, secret = SECRET): string =>
  `v1,${createHmac("sha256", Buffer.from(secret.slice("whsec_".length), "base64"))
    .update(`${id}.${timestamp}.${body}`, "utf8")
    .digest("base64")}`

interface Pushed {
  url: string
  body: { document: Record<string, unknown>; kid: string; signature: string }
}

/**
 * adr/0036 Ek 2026-12-11: the shared Resend account's one webhook. Nothing
 * is read before Svix's signature over the exact bytes passes; a hard
 * bounce or a complaint is handed, signed with the control plane's key, to
 * the shop its send was tagged with; anything else, or a report that
 * reaches no shop, is acknowledged (200) and goes nowhere. A shop that
 * cannot take it gets Resend to try again (503).
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let owner: Member
    let shopId: string
    const realFetch = globalThis.fetch
    const pushed: Pushed[] = []
    let shopStatus = 200

    beforeAll(async () => {
      owner = await makeMember(http, getContainer(), "owner")
      await ensureSigningKey(getContainer())
      const tenant = await makeTenant(http, owner)
      shopId = tenant.id
      const tenants = getContainer().resolve<TenantsModuleService>(TENANTS_MODULE)
      await tenants.updateTenants({ id: shopId, api_base_url: SHOP_BASE })
      // The shop's internal address answered here; anything else goes out as it would
      jest.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
        const url = input instanceof Request ? input.url : String(input)
        if (!url.startsWith(SHOP_BASE)) {
          return realFetch(input, init)
        }
        const sent = typeof init?.body === "string" ? init.body : "{}"
        pushed.push({ url, body: JSON.parse(sent) as Pushed["body"] })
        return new Response("{}", { status: shopStatus })
      })
    })

    afterAll(() => {
      jest.restoreAllMocks()
    })

    beforeEach(() => {
      pushed.length = 0
      shopStatus = 200
    })

    const post = (
      body: string,
      options: { id?: string; timestamp?: string; signature?: string } = {}
    ): Promise<Answer<{ message?: string }>> => {
      const id = options.id ?? `msg_${randomUUID()}`
      const timestamp = options.timestamp ?? String(Math.floor(Date.now() / 1000))
      return http.post(HOOK, body, {
        ...anyStatus,
        headers: {
          "content-type": "application/json",
          "svix-id": id,
          "svix-timestamp": timestamp,
          "svix-signature": options.signature ?? sign(id, timestamp, body),
        },
      })
    }

    const bounce = (tags: Record<string, string>, to = "geri-donen@example.org") =>
      JSON.stringify({
        type: "email.bounced",
        created_at: new Date().toISOString(),
        data: { to: [to], bounce: { type: "Permanent", subType: "General" }, tags },
      })

    it("refuses a report without a valid signature, reading nothing", async () => {
      const body = bounce({ tenant_id: shopId })
      const stale = String(Math.floor(Date.now() / 1000) - 10 * 60)

      expect((await post(body, { signature: "v1,AAAA" })).status).toBe(401)
      expect((await post(body, { timestamp: stale })).status).toBe(401)
      const other = `whsec_${randomBytes(24).toString("base64")}`
      const id = "msg_other_secret"
      const now = String(Math.floor(Date.now() / 1000))
      expect(
        (await post(body, { id, timestamp: now, signature: sign(id, now, body, other) })).status
      ).toBe(401)
      expect(pushed).toHaveLength(0)
    })

    it("hands a hard bounce to its shop, signed, once per event id", async () => {
      const id = `msg_${randomUUID()}`
      const body = bounce({ tenant: "eski", tenant_id: shopId })

      const answer = await post(body, { id })
      const again = await post(body, { id })

      expect([answer.status, again.status]).toEqual([200, 200])
      expect(pushed).toHaveLength(1)
      const [first] = pushed
      expect(first?.url).toBe(new URL(RESEND_REPORT_PATH, SHOP_BASE).toString())
      expect(first?.body.document).toMatchObject({
        tenant_id: shopId,
        event_id: id,
        event_type: "email.bounced",
        reason: "bounce",
        detail: "General",
        recipients: ["geri-donen@example.org"],
      })
      const keys = parsePublicKeys((await publishedKeys(getContainer())).env_value, "keys")
      expect(
        verifyDocument(
          RESEND_REPORT_PURPOSE,
          first?.body.document,
          first?.body ?? { kid: "", signature: "" },
          (kid) => keys.get(kid)
        )
      ).toMatchObject({ ok: true })
    })

    it("acknowledges what no shop needs or no shop is found for", async () => {
      const delivered = JSON.stringify({
        type: "email.delivered",
        data: { to: ["alici@example.org"], tags: { tenant_id: shopId } },
      })
      expect((await post(delivered)).status).toBe(200)
      expect((await post(bounce({}))).status).toBe(200)
      expect((await post(bounce({ tenant_id: "ten_01JCP0YOK0000000000000000" }))).status).toBe(200)
      expect((await post(bounce({ tenant_id: "../../x" }))).status).toBe(200)
      expect(pushed).toHaveLength(0)
    })

    it("asks Resend to try again while the shop cannot take it, then hands it on", async () => {
      const id = `msg_${randomUUID()}`
      const body = bounce({ tenant_id: shopId })

      shopStatus = 503
      expect((await post(body, { id })).status).toBe(503)
      shopStatus = 200
      expect((await post(body, { id })).status).toBe(200)
      expect(pushed).toHaveLength(2)

      // A shop's refusal is final: Resend trying again would get the same
      shopStatus = 403
      expect((await post(bounce({ tenant_id: shopId }))).status).toBe(200)
    })

    it("is off without its secret", async () => {
      delete process.env["RESEND_WEBHOOK_SECRET"]
      try {
        expect((await post(bounce({ tenant_id: shopId }))).status).toBe(404)
      } finally {
        process.env["RESEND_WEBHOOK_SECRET"] = SECRET
      }
      expect(pushed).toHaveLength(0)
    })
  },
})
