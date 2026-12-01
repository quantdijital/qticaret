import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { signRequest } from "@qticaret/server-kit"
import type { Ed25519Signer } from "@qticaret/server-kit"
import {
  SUPPORT_ATTACHMENT_MAX_BYTES,
  SUPPORT_DESK_PATHS,
  SUPPORT_PENDING_ATTACHMENTS_MAX,
  supportOneResponseSchema,
  supportThreadResponseSchema,
  supportUploadResponseSchema,
} from "@qticaret/types/control-plane"
import sharp from "sharp"
import { ensureSigningKey, shopKey, signedGet, signedPost } from "../helpers/fleet"
import { anyStatus, makeMember } from "../helpers/staff"
import type { Answer, HttpClient, Member } from "../helpers/staff"
import { client, makeTenant } from "../helpers/tenants"

jest.setTimeout(240 * 1000)

const S = "/admin/cp/support-requests"
const AUTHOR = { id: "user_01OWNER", name: "Deniz Yılmaz" }

interface Shop {
  id: string
  signer: Ed25519Signer
}

/** A small picture, with a camera's metadata when asked (EXIF with a place). */
const picture = (format: "png" | "jpeg" | "webp" | "gif", exif = false) => {
  const image = sharp({
    create: { width: 64, height: 48, channels: 3, background: { r: 200, g: 40, b: 40 } },
  })
  const marked = exif ? image.withExif({ IFD0: { Copyright: "Gizli Konum 41.0,29.0" } }) : image
  return marked.toFormat(format).toBuffer()
}

/**
 * adr/0061 Ek "Destek talepleri" (2026-12-01): images on support requests.
 * Decided by their bytes, re-encoded without their metadata, kept pending
 * under their uploader until a message names them, and served only to who
 * may read the request: a shop never another shop's, nor a staff note's.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const call = client(http)
    let operator: Member
    let readonly: Member

    beforeAll(async () => {
      operator = await makeMember(http, getContainer(), "operator")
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
      http.get(path, {
        ...anyStatus,
        responseType: "arraybuffer",
        headers: signedGet(path, as.id, as.signer),
      })

    const json = async (as: Shop, path: string): Promise<unknown> => {
      const answer = await http.get(path, {
        ...anyStatus,
        headers: signedGet(path, as.id, as.signer),
      })
      expect(answer.status).toBe(200)
      return answer.data
    }

    const upload = (as: Shop, bytes: Buffer): Promise<Answer> => {
      const path = SUPPORT_DESK_PATHS.attachments
      return http.post(path, bytes, {
        ...anyStatus,
        headers: {
          ...signRequest({ method: "POST", path, tenantId: as.id, body: bytes, signer: as.signer }),
          "content-type": "application/octet-stream",
        },
      })
    }

    async function uploaded(as: Shop, bytes: Buffer) {
      const answer = await upload(as, bytes)
      expect(answer.status).toBe(201)
      return supportUploadResponseSchema.parse(answer.data).attachment
    }

    async function open(as: Shop, attachmentIds: string[] = []) {
      const answer = await post(as, SUPPORT_DESK_PATHS.requests, {
        subject: "Ödeme sayfası boş",
        category: "payment",
        body: "Ekran görüntüsü ekte.",
        author: AUTHOR,
        attachment_ids: attachmentIds,
      })
      expect(answer.status).toBe(201)
      return supportOneResponseSchema.parse(answer.data).request
    }

    const imagePath = (requestId: string, id: string) =>
      `${SUPPORT_DESK_PATHS.attachment}?request_id=${requestId}&id=${id}`

    it("keeps a shop's image re-encoded, without its metadata, and serves it as an image only", async () => {
      const as = await shop()
      const attachment = await uploaded(as, await picture("jpeg", true))
      expect(attachment).toMatchObject({ mime_type: "image/jpeg", width: 64, height: 48 })
      const request = await open(as, [attachment.id])

      const thread = supportThreadResponseSchema.parse(
        await json(as, `${SUPPORT_DESK_PATHS.thread}?id=${request.id}`)
      )
      expect(thread.messages[0]?.attachments).toEqual([attachment])

      const image = await get(as, imagePath(request.id, attachment.id))
      expect(image.status).toBe(200)
      expect(image.headers["content-type"]).toBe("image/jpeg")
      expect(image.headers["x-content-type-options"]).toBe("nosniff")
      expect(image.headers["content-disposition"]).toMatch(/^attachment;/)
      expect(image.headers["cache-control"]).toContain("private")
      const bytes = Buffer.from(image.data as unknown as ArrayBuffer)
      const meta = await sharp(bytes).metadata()
      expect(meta.format).toBe("jpeg")
      expect(meta.exif).toBeUndefined()
      expect(bytes.toString("latin1")).not.toContain("Gizli Konum")

      // Staff read it too
      const staff = await call.get(`${S}/${request.id}/attachments/${attachment.id}`, readonly)
      expect(staff.status).toBe(200)
      expect(staff.headers["content-type"]).toBe("image/jpeg")
    })

    it("decides the type by the bytes: GIF, SVG and a broken PNG are refused", async () => {
      const as = await shop()
      const png = await picture("png")
      for (const bytes of [
        await picture("gif"),
        Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
        Buffer.concat([png.subarray(0, 40), Buffer.alloc(200, 7)]),
        Buffer.from("<html><body>not an image</body></html>"),
      ]) {
        const answer = await upload(as, bytes)
        expect(answer.status).toBe(400)
        expect(answer.data).toMatchObject({ message: "support.attachment_type" })
      }
    })

    it("refuses a file past 5 MB on both routes, and more than five images on a message", async () => {
      const as = await shop()
      const large = Buffer.alloc(SUPPORT_ATTACHMENT_MAX_BYTES + 1, 0xff)
      expect((await upload(as, large)).status).toBe(413)
      const request = await open(as)
      const staff = await http.post(`${S}/${request.id}/attachments`, large, {
        ...anyStatus,
        headers: { ...operator.headers, "content-type": "application/octet-stream" },
      })
      expect(staff.status).toBe(400)
      expect(staff.data).toMatchObject({ message: "support.attachment_too_large" })

      const ids = []
      for (let i = 0; i < 6; i += 1) {
        ids.push((await uploaded(as, await picture("png"))).id)
      }
      const tooMany = await post(as, SUPPORT_DESK_PATHS.messages, {
        request_id: request.id,
        body: "Altı görsel",
        author: AUTHOR,
        attachment_ids: ids,
      })
      expect(tooMany.status).toBe(400)
    })

    it("never lets a shop use or read another shop's image", async () => {
      const first = await shop()
      const second = await shop()
      const mine = await uploaded(first, await picture("webp"))
      const request = await open(first, [mine.id])
      // Second shop names the first one's image, sent or pending: as unknown as none
      const pending = await uploaded(first, await picture("png"))
      for (const id of [mine.id, pending.id]) {
        const answer = await post(second, SUPPORT_DESK_PATHS.requests, {
          subject: "Başkasının görseli",
          category: "other",
          body: "Deneme",
          author: AUTHOR,
          attachment_ids: [id],
        })
        expect(answer.status).toBe(400)
        expect(answer.data).toMatchObject({ message: "support.attachment_unknown" })
      }
      expect((await get(second, imagePath(request.id, mine.id))).status).toBe(404)
      const theirs = await open(second)
      expect((await get(second, imagePath(theirs.id, mine.id))).status).toBe(404)
      // A pending image is served to nobody
      expect((await get(first, imagePath(request.id, pending.id))).status).toBe(404)
    })

    it("keeps an internal note's image from the shop", async () => {
      const as = await shop()
      const request = await open(as)
      const up = await http.post(`${S}/${request.id}/attachments`, await picture("png"), {
        ...anyStatus,
        headers: { ...operator.headers, "content-type": "image/png" },
      })
      expect(up.status).toBe(201)
      const id = (up.data as { attachment: { id: string } }).attachment.id
      const note = await call.post(
        `${S}/${request.id}/messages`,
        { body: "Ödeme sağlayıcısının ekranı", internal: true, attachment_ids: [id] },
        operator
      )
      expect(note.status).toBe(200)
      const text = JSON.stringify(await json(as, `${SUPPORT_DESK_PATHS.thread}?id=${request.id}`))
      expect(text).not.toContain(id)
      expect((await get(as, imagePath(request.id, id))).status).toBe(404)
      expect((await call.get(`${S}/${request.id}/attachments/${id}`, readonly)).status).toBe(200)
      // Staff's pending images are their own: the shop cannot send one
      const another = await http.post(`${S}/${request.id}/attachments`, await picture("png"), {
        ...anyStatus,
        headers: { ...operator.headers, "content-type": "image/png" },
      })
      const staffPending = (another.data as { attachment: { id: string } }).attachment.id
      const stolen = await post(as, SUPPORT_DESK_PATHS.messages, {
        request_id: request.id,
        body: "Bu benim",
        author: AUTHOR,
        attachment_ids: [staffPending],
      })
      expect(stolen.status).toBe(400)
      // A read-only member uploads nothing
      const refused = await http.post(`${S}/${request.id}/attachments`, await picture("png"), {
        ...anyStatus,
        headers: { ...readonly.headers, "content-type": "image/png" },
      })
      expect(refused.status).toBe(403)
    })

    it("holds a shop's waiting uploads to their limit", async () => {
      const as = await shop()
      const png = await picture("png")
      for (let i = 0; i < SUPPORT_PENDING_ATTACHMENTS_MAX; i += 1) {
        await uploaded(as, png)
      }
      const over = await upload(as, png)
      expect(over.status).toBe(409)
      expect(over.data).toMatchObject({ message: "support.attachments_pending_full" })
    })
  },
})
