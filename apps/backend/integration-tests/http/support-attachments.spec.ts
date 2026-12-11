import { createServer } from "node:http"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MemoryNonceStore, verifySignedRequest } from "@qticaret/server-kit"
import {
  SUPPORT_ATTACHMENT_MAX_BYTES,
  STAFF_DIRECTORY_PATH,
  SUPPORT_DESK_PATHS,
} from "@qticaret/types/control-plane"
import { TENANT_ID } from "@qticaret/types/control-plane/testing"
import sharp from "sharp"
import { forgetProcessCaches } from "../../src/lib/cache/process-caches"
import { createAdminUser } from "../helpers/admin"
import { MANAGED_ENV, listen, shop } from "../helpers/control-plane"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"

jest.setTimeout(240 * 1000)

const ATTACHMENT = {
  id: "supatt_01PNG",
  mime_type: "image/png",
  width: 64,
  height: 48,
  size: 120,
}

interface Seen {
  method: string
  path: string
  body: Buffer
  signed: boolean
}

/** A stand-in control plane: each request's signature checked over its exact bytes. */
function fakeControlPlane() {
  const nonces = new MemoryNonceStore()
  const seen: Seen[] = []
  const state = {
    status: 200,
    type: "application/json",
    body: {} as unknown,
    bytes: null as Buffer | null,
  }
  const server = createServer((req, res) => {
    // The staff directory report (adr/0094 Ek 2026-12-11 §5) goes out on its own when a
    // case makes a staff user; it is not the desk's, so it is answered and not counted
    if (req.url === STAFF_DIRECTORY_PATH) {
      req.resume()
      res.writeHead(200, { "content-type": "application/json" }).end("{}")
      return
    }
    const chunks: Buffer[] = []
    req.on("data", (chunk: Buffer) => chunks.push(chunk))
    req.on("end", () => {
      const body = Buffer.concat(chunks)
      void verifySignedRequest(
        { method: req.method ?? "", path: req.url ?? "", headers: req.headers, body },
        {
          publicKey: (kid, tenantId) =>
            kid === shop.kid && tenantId === TENANT_ID ? shop.privateKey : undefined,
          nonces,
        }
      ).then((verified) => {
        seen.push({ method: req.method ?? "", path: req.url ?? "", body, signed: verified.ok })
        res.writeHead(verified.ok ? state.status : 401, { "content-type": state.type })
        res.end(state.bytes ?? JSON.stringify(verified.ok ? state.body : {}))
      })
    })
  })
  return { server, seen, state }
}

const picture = (format: "png" | "gif") =>
  sharp({ create: { width: 64, height: 48, channels: 3, background: "#c83" } })
    .toFormat(format)
    .toBuffer()

/**
 * adr/0061 Ek "Destek talepleri" (2026-12-01): the owner's images on
 * support requests. Checked by their bytes before anything is sent, sent
 * signed as they are, read back only through the control plane (which
 * answers for the shop of the signature) and served as an image only.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const plane = fakeControlPlane()
    let url = ""
    let owner: Awaited<ReturnType<typeof createAdminUser>>
    const saved: Record<string, string | undefined> = {}

    beforeAll(async () => {
      url = await listen(plane.server)
      for (const name of Object.keys(MANAGED_ENV)) {
        saved[name] = process.env[name]
      }
      for (const [name, value] of Object.entries({ ...MANAGED_ENV, CONTROL_PLANE_URL: url })) {
        process.env[name] = value
      }
      forgetProcessCaches()
    })

    afterAll(() => {
      plane.server.close()
      for (const [name, value] of Object.entries(saved)) {
        if (value === undefined) {
          Reflect.deleteProperty(process.env, name)
        } else {
          process.env[name] = value
        }
      }
    })

    beforeEach(async () => {
      plane.seen.length = 0
      Object.assign(plane.state, { status: 200, type: "application/json", body: {}, bytes: null })
      owner = await createAdminUser(http, getContainer())
    })

    const upload = (bytes: Buffer, headers = owner.plain) =>
      settle(
        http.post("/admin/support-requests/attachments", bytes, {
          headers: { ...headers, "content-type": "application/octet-stream" },
        })
      )

    it("sends an image signed as its exact bytes and answers the pending attachment", async () => {
      plane.state.status = 201
      plane.state.body = { attachment: ATTACHMENT }
      const png = await picture("png")
      const answer = await upload(png)
      expect(answer.status).toBe(201)
      expect(answer.data).toEqual({ attachment: ATTACHMENT })
      expect(plane.seen).toHaveLength(1)
      expect(plane.seen[0]).toMatchObject({
        method: "POST",
        path: SUPPORT_DESK_PATHS.attachments,
        signed: true,
      })
      expect(plane.seen[0]?.body.equals(png)).toBe(true)
    })

    it("refuses another type by its bytes, and a file past 5 MB, before anything is sent", async () => {
      for (const bytes of [
        await picture("gif"),
        Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
        Buffer.from("<html><script>alert(1)</script></html>"),
      ]) {
        const answer = await upload(bytes)
        expect(answer.status).toBe(400)
        expect(answer.data).toMatchObject({ message: "support.attachment_type" })
      }
      const large = await upload(Buffer.alloc(SUPPORT_ATTACHMENT_MAX_BYTES + 1, 0xff))
      expect(large.status).toBe(400)
      expect(large.data).toMatchObject({ message: "support.attachment_too_large" })
      expect(plane.seen).toHaveLength(0)
    })

    it("refuses more than five images on a message, and passes the control plane's refusals", async () => {
      const ids = Array.from({ length: 6 }, (_, i) => `supatt_0${String(i)}`)
      const tooMany = await settle(
        http.post(
          "/admin/support-requests/supreq_01/messages",
          { body: "Görseller", attachment_ids: ids },
          { headers: owner.plain }
        )
      )
      expect(tooMany.status).toBe(400)
      expect(plane.seen).toHaveLength(0)

      // Another shop's image, named on a message: the control plane's 400 by its key
      plane.state.status = 400
      plane.state.body = { type: "invalid_data", message: "support.attachment_unknown" }
      const foreign = await settle(
        http.post(
          "/admin/support-requests/supreq_01/messages",
          { body: "Başkasının", attachment_ids: ["supatt_01OTHER"] },
          { headers: owner.plain }
        )
      )
      expect(foreign.status).toBe(400)
      expect(foreign.data).toMatchObject({ message: "support.attachment_unknown" })
      const sent = JSON.parse(plane.seen[0]?.body.toString("utf8") ?? "{}") as object
      expect(sent).toMatchObject({ attachment_ids: ["supatt_01OTHER"] })
    })

    it("serves an image of the shop's request as an image only, and 404s what the control plane does not give", async () => {
      plane.state.type = "image/png"
      plane.state.bytes = await picture("png")
      const image = await settle(
        http.get("/admin/support-requests/supreq_01/attachments/supatt_01PNG", {
          headers: owner.plain,
          responseType: "arraybuffer",
        })
      )
      expect(image.status).toBe(200)
      expect(image.headers["content-type"]).toBe("image/png")
      expect(image.headers["x-content-type-options"]).toBe("nosniff")
      expect(image.headers["content-disposition"]).toMatch(/^attachment;/)
      expect(image.headers["cache-control"]).toContain("private")
      expect(plane.seen.at(-1)?.path).toBe(
        `${SUPPORT_DESK_PATHS.attachment}?request_id=supreq_01&id=supatt_01PNG`
      )

      // Another shop's image, a note's, a pending one: the control plane's 404
      plane.state.status = 404
      plane.state.type = "application/json"
      plane.state.bytes = null
      plane.state.body = { message: "support.attachment_unknown" }
      const missing = await settle(
        http.get("/admin/support-requests/supreq_01/attachments/supatt_01NOTE", {
          headers: owner.plain,
        })
      )
      expect(missing.status).toBe(404)

      // Bytes that are not the type the answer names are never passed on
      plane.state.status = 200
      plane.state.type = "image/png"
      plane.state.bytes = Buffer.from("<html><script>alert(1)</script></html>")
      const forged = await settle(
        http.get("/admin/support-requests/supreq_01/attachments/supatt_01PNG", {
          headers: owner.plain,
        })
      )
      expect(forged.status).toBeGreaterThanOrEqual(500)
      expect(String(forged.headers["content-type"])).not.toContain("text/html")
    })

    it("is the owner's alone", async () => {
      const admin = await createAdminUser(http, getContainer(), "admin")
      const answer = await upload(await picture("png"), admin.plain)
      expect(answer.status).toBe(403)
      const image = await settle(
        http.get("/admin/support-requests/supreq_01/attachments/supatt_01PNG", {
          headers: admin.plain,
        })
      )
      expect(image.status).toBe(403)
      expect(plane.seen).toHaveLength(0)
    })
  },
})
