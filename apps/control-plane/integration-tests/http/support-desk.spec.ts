import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import type { Ed25519Signer } from "@qticaret/server-kit"
import {
  SUPPORT_DAILY_MAX,
  SUPPORT_DESK_PATHS,
  supportListResponseSchema,
  supportOneResponseSchema,
  supportThreadResponseSchema,
} from "@qticaret/types/control-plane"
import { ensureSigningKey, shopKey, signedGet, signedPost } from "../helpers/fleet"
import { anyStatus, makeMember } from "../helpers/staff"
import type { Answer, HttpClient, Member } from "../helpers/staff"
import { auditRows, client, makeTenant } from "../helpers/tenants"

jest.setTimeout(240 * 1000)

const S = "/admin/cp/support-requests"
const AUTHOR = { id: "user_01OWNER", name: "Deniz Yılmaz" }

interface Shop {
  id: string
  signer: Ed25519Signer
}

/**
 * adr/0061 Ek "Destek talepleri": a shop's owner opens a request over the
 * signed API and reads only its own; staff answer under their name, keep
 * internal notes the shop never reads, assign and close. The shop is the
 * signature's, never the body's; plain text only; limits per shop.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const call = client(http)
    let owner: Member
    let operator: Member
    let finance: Member
    let readonly: Member

    beforeAll(async () => {
      owner = await makeMember(http, getContainer(), "owner")
      operator = await makeMember(http, getContainer(), "operator")
      finance = await makeMember(http, getContainer(), "finance")
      readonly = await makeMember(http, getContainer(), "readonly")
      await ensureSigningKey(getContainer())
    })

    async function shop(): Promise<Shop> {
      const tenant = await makeTenant(http, operator)
      return { id: tenant.id, signer: await shopKey(getContainer(), tenant.id) }
    }

    const post = (as: Shop, path: string, body: unknown): Promise<Answer> => {
      const raw = JSON.stringify(body)
      return http.post(path, raw, {
        ...anyStatus,
        headers: signedPost(path, as.id, as.signer, raw),
      })
    }

    const get = (as: Shop, path: string): Promise<Answer> =>
      http.get(path, { ...anyStatus, headers: signedGet(path, as.id, as.signer) })

    async function open(as: Shop, subject = "Kargo etiketi basılmıyor") {
      const answer = await post(as, SUPPORT_DESK_PATHS.requests, {
        subject,
        category: "shipping",
        body: "Aras siparişlerinde etiket boş çıkıyor.\nDün akşamdan beri.",
        author: AUTHOR,
      })
      expect(answer.status).toBe(201)
      return supportOneResponseSchema.parse(answer.data).request
    }

    const threadOf = async (as: Shop, id: string) => {
      const answer = await get(as, `${SUPPORT_DESK_PATHS.thread}?id=${id}`)
      expect(answer.status).toBe(200)
      return supportThreadResponseSchema.parse(answer.data)
    }

    it("opens a request for the signing shop and lists only its own", async () => {
      const first = await shop()
      const second = await shop()
      const request = await open(first)
      expect(request).toMatchObject({ state: "waiting_staff", unread: 0, category: "shipping" })
      // Review L2: each shop counts its own requests
      expect(request.number).toBe(1)
      expect((await open(first, "İkinci soru")).number).toBe(2)

      const mine = supportListResponseSchema.parse(
        (await get(first, SUPPORT_DESK_PATHS.requests)).data
      )
      expect(mine.requests.map((one) => one.number).sort()).toEqual([1, 2])
      const theirs = supportListResponseSchema.parse(
        (await get(second, SUPPORT_DESK_PATHS.requests)).data
      )
      expect(theirs.requests).toEqual([])
      expect((await open(second)).number).toBe(1)
      // Another shop's request is as unknown as none
      const foreign = await get(second, `${SUPPORT_DESK_PATHS.thread}?id=${request.id}`)
      expect(foreign.status).toBe(404)
      expect(foreign.data).toMatchObject({ message: "support.request_unknown" })
      const write = await post(second, SUPPORT_DESK_PATHS.messages, {
        request_id: request.id,
        body: "Merhaba",
        author: AUTHOR,
      })
      expect(write.status).toBe(404)
    })

    it("refuses a body naming a shop, an unknown field, control characters or HTML-free blank text", async () => {
      const as = await shop()
      const base = { subject: "Fatura", category: "invoice", body: "Soru", author: AUTHOR }
      for (const body of [
        { ...base, tenant_id: "ten_other" },
        { ...base, subject: "Fa\u0007tura" },
        { ...base, subject: "İki\nsatır" },
        { ...base, body: "   " },
        { ...base, category: "billing" },
        { ...base, author: { id: "cus_01", name: "X" } },
      ]) {
        const answer = await post(as, SUPPORT_DESK_PATHS.requests, body)
        expect(answer.status).toBe(400)
      }
      // Without a signature nothing answers
      const unsigned = await http.post(SUPPORT_DESK_PATHS.requests, base, anyStatus)
      expect(unsigned.status).toBe(401)
    })

    it("lets staff answer under their name, keeps internal notes from the shop, and counts unread", async () => {
      const as = await shop()
      const request = await open(as)
      const summaryBefore = await call.get(`${S}/summary`, readonly)
      expect((summaryBefore.data as { unread: number }).unread).toBeGreaterThan(0)

      const note = await call.post(
        `${S}/${request.id}/messages`,
        { body: "Kargo entegrasyonunu kontrol et", internal: true },
        operator
      )
      expect(note.status).toBe(200)
      const reply = await call.post(
        `${S}/${request.id}/messages`,
        { body: "Etiket servisini yeniledik, tekrar dener misiniz?", internal: false },
        finance
      )
      expect(reply.status).toBe(200)
      expect(reply.data).toMatchObject({ request: { state: "waiting_shop", unread: false } })

      const thread = await threadOf(as, request.id)
      expect(thread.request).toMatchObject({ state: "waiting_shop", unread: 1 })
      expect(thread.messages.map((one) => one.from)).toEqual(["shop", "staff"])
      const text = JSON.stringify(thread)
      expect(text).not.toContain("entegrasyonunu kontrol")
      // The member's e-mail never reaches the shop
      expect(text).not.toContain(finance.email)

      const read = await post(as, SUPPORT_DESK_PATHS.read, { request_id: request.id })
      expect(supportOneResponseSchema.parse(read.data).request.unread).toBe(0)

      // Review M1: a note after the answer changes nothing the shop sees
      const seen = supportOneResponseSchema.parse(read.data).request
      const later = await call.post(
        `${S}/${request.id}/messages`,
        { body: "Sonra bakılacak", internal: true },
        operator
      )
      expect(later.status).toBe(200)
      expect((await threadOf(as, request.id)).request).toEqual(seen)

      const staffView = await call.get(`${S}/${request.id}`, readonly)
      expect(staffView.status).toBe(200)
      const messages = (staffView.data as { messages: { internal: boolean }[] }).messages
      expect(messages.map((one) => one.internal)).toEqual([false, true, false, true])
      const reads = await auditRows(getContainer(), {
        resource_type: "support_request",
        resource_id: request.id,
        kind: "sensitive_read",
      })
      expect(reads.length).toBeGreaterThan(0)
    })

    it("keeps answers to who may give them, and assigns to active staff only", async () => {
      const as = await shop()
      const request = await open(as)
      const refused = await call.post(
        `${S}/${request.id}/messages`,
        { body: "Merhaba", internal: false },
        readonly
      )
      expect(refused.status).toBe(403)
      const unknown = await call.post(
        `${S}/${request.id}/assign`,
        { assignee_id: "user_nobody" },
        owner
      )
      expect(unknown.status).toBe(400)
      const assigned = await call.post(
        `${S}/${request.id}/assign`,
        { assignee_id: operator.userId },
        owner
      )
      expect(assigned.status).toBe(200)
      expect(assigned.data).toMatchObject({ request: { assignee: { id: operator.userId } } })
      const listed = await call.get(`${S}?tenant_id=${as.id}&state=all`, readonly)
      expect((listed.data as { count: number }).count).toBe(1)
    })

    it("closes and reopens from either side; a closed request takes notes only", async () => {
      const as = await shop()
      const request = await open(as)
      const closed = await post(as, SUPPORT_DESK_PATHS.status, {
        request_id: request.id,
        action: "close",
        author: AUTHOR,
      })
      expect(supportOneResponseSchema.parse(closed.data).request.state).toBe("closed")
      const late = await post(as, SUPPORT_DESK_PATHS.messages, {
        request_id: request.id,
        body: "Bir şey daha",
        author: AUTHOR,
      })
      expect(late.status).toBe(409)
      expect(late.data).toMatchObject({ message: "support.closed" })
      const reply = await call.post(
        `${S}/${request.id}/messages`,
        { body: "Yanıt", internal: false },
        operator
      )
      expect(reply.status).toBe(409)
      const note = await call.post(
        `${S}/${request.id}/messages`,
        { body: "Kapandı, not", internal: true },
        operator
      )
      expect(note.status).toBe(200)
      const reopened = await call.post(`${S}/${request.id}/reopen`, {}, operator)
      expect(reopened.data).toMatchObject({ request: { state: "waiting_staff" } })
      const audits = await auditRows(getContainer(), {
        resource_type: "support_request",
        resource_id: request.id,
        actor_type: "tenant",
      })
      expect(audits.map((row) => row.action)).toEqual(
        expect.arrayContaining(["support.request_opened", "support.shop_closed"])
      )
      // The words are never in the audit
      expect(JSON.stringify(audits)).not.toContain("etiket")
    })

    it("holds a shop to its daily number of new requests", async () => {
      const as = await shop()
      for (let index = 0; index < SUPPORT_DAILY_MAX; index += 1) {
        await open(as, `Soru ${String(index + 1)}`)
      }
      const over = await post(as, SUPPORT_DESK_PATHS.requests, {
        subject: "Bir tane daha",
        category: "other",
        body: "Merhaba",
        author: AUTHOR,
      })
      expect(over.status).toBe(409)
      expect(over.data).toMatchObject({ message: "support.daily_limit" })
    })
  },
})
