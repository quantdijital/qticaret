import { createServer } from "node:http"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MemoryNonceStore, verifySignedRequest } from "@qticaret/server-kit"
import { STAFF_DIRECTORY_PATH, SUPPORT_DESK_PATHS } from "@qticaret/types/control-plane"
import { TENANT_ID } from "@qticaret/types/control-plane/testing"
import { forgetProcessCaches } from "../../src/lib/cache/process-caches"
import { createAdminUser } from "../helpers/admin"
import { MANAGED_ENV, listen, shop } from "../helpers/control-plane"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"

jest.setTimeout(240 * 1000)

const SUMMARY = {
  id: "supreq_01",
  number: 7,
  subject: "Kargo etiketi",
  category: "shipping",
  state: "waiting_staff",
  created_at: "2026-11-30T10:00:00.000Z",
  last_message_at: "2026-11-30T10:00:00.000Z",
  unread: 0,
}

interface Seen {
  method: string
  path: string
  body: string
  signed: boolean
}

/** A stand-in control plane: checks each signed request over its exact bytes, answers as told. */
function fakeSupportDesk() {
  const nonces = new MemoryNonceStore()
  const seen: Seen[] = []
  const state = { status: 200, body: {} as unknown }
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
      const body = Buffer.concat(chunks).toString("utf8")
      void verifySignedRequest(
        { method: req.method ?? "", path: req.url ?? "", headers: req.headers, body },
        {
          publicKey: (kid, tenantId) =>
            kid === shop.kid && tenantId === TENANT_ID ? shop.privateKey : undefined,
          nonces,
        }
      ).then((verified) => {
        seen.push({ method: req.method ?? "", path: req.url ?? "", body, signed: verified.ok })
        res.writeHead(verified.ok ? state.status : 401, { "content-type": "application/json" })
        res.end(JSON.stringify(verified.ok ? state.body : {}))
      })
    })
  })
  return { server, seen, state }
}

/**
 * adr/0061 Ek "Destek talepleri": the owner's support requests, carried
 * to a stand-in control plane signed. The owner's alone; the shop's user
 * is the session's (never the body's); an unmanaged shop says so; the
 * control plane's refusals come back by their keys.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const desk = fakeSupportDesk()
    let url = ""
    let owner: Awaited<ReturnType<typeof createAdminUser>>
    const saved: Record<string, string | undefined> = {}

    const managed = (on: boolean) => {
      for (const [name, value] of Object.entries({ ...MANAGED_ENV, CONTROL_PLANE_URL: url })) {
        if (on) {
          process.env[name] = value
        } else {
          Reflect.deleteProperty(process.env, name)
        }
      }
      forgetProcessCaches()
    }

    beforeAll(async () => {
      url = await listen(desk.server)
      for (const name of Object.keys(MANAGED_ENV)) {
        saved[name] = process.env[name]
      }
    })

    afterAll(() => {
      desk.server.close()
      for (const [name, value] of Object.entries(saved)) {
        if (value === undefined) {
          Reflect.deleteProperty(process.env, name)
        } else {
          process.env[name] = value
        }
      }
    })

    beforeEach(async () => {
      desk.seen.length = 0
      owner = await createAdminUser(http, getContainer())
    })

    const get = (path: string, headers = owner.plain) => settle(http.get(path, { headers }))
    const post = (path: string, body: unknown, headers = owner.plain) =>
      settle(http.post(path, body, { headers }))

    it("says an unmanaged shop is not connected, and opens nothing", async () => {
      managed(false)
      const list = await get("/admin/support-requests")
      expect(list.status).toBe(200)
      expect(list.data).toEqual({ connection: "unmanaged", requests: [], unread_total: 0 })
      const made = await post("/admin/support-requests", {
        subject: "Kargo",
        category: "shipping",
        body: "Merhaba",
      })
      expect(made.status).toBe(409)
      expect(made.data).toMatchObject({ message: "support.unmanaged" })
      expect(desk.seen).toHaveLength(0)
    })

    it("opens a request signed, under the signed-in owner, nothing in the body naming the shop", async () => {
      managed(true)
      desk.state.status = 201
      desk.state.body = { request: SUMMARY }
      const made = await post("/admin/support-requests", {
        subject: "Kargo etiketi",
        category: "shipping",
        body: "Etiket boş çıkıyor.\nDün akşamdan beri.",
      })
      expect(made.status).toBe(201)
      expect(made.data).toMatchObject({ request: { id: "supreq_01", number: 7 } })
      expect(desk.seen).toHaveLength(1)
      const [sent] = desk.seen
      expect(sent).toMatchObject({
        method: "POST",
        path: SUPPORT_DESK_PATHS.requests,
        signed: true,
      })
      const body = JSON.parse(sent?.body ?? "{}") as Record<string, unknown>
      expect(body).not.toHaveProperty("tenant_id")
      expect(body["author"]).toMatchObject({ id: owner.userId })
    })

    it("refuses a body with a shop, an author or control characters before anything is sent", async () => {
      managed(true)
      for (const body of [
        { subject: "Kargo", category: "shipping", body: "Merhaba", tenant_id: "ten_x" },
        { subject: "Kargo", category: "shipping", body: "Merhaba", author: { id: "user_x" } },
        { subject: "Kar\u0007go", category: "shipping", body: "Merhaba" },
        { subject: "Kargo", category: "billing", body: "Merhaba" },
      ]) {
        const answer = await post("/admin/support-requests", body)
        expect(answer.status).toBe(400)
      }
      expect(desk.seen).toHaveLength(0)
    })

    it("passes the control plane's refusals by their keys, and reads a thread by its id", async () => {
      managed(true)
      desk.state.status = 409
      desk.state.body = { type: "conflict", message: "support.closed" }
      const late = await post("/admin/support-requests/supreq_01/messages", { body: "Bir şey" })
      expect(late.status).toBe(409)
      expect(late.data).toMatchObject({ message: "support.closed" })

      desk.state.status = 200
      desk.state.body = {
        request: { ...SUMMARY, state: "waiting_shop", unread: 1 },
        messages: [
          {
            id: "supmsg_01",
            from: "staff",
            author_name: "Ayşe",
            body: "Tekrar dener misiniz?",
            created_at: "2026-11-30T11:00:00.000Z",
          },
        ],
      }
      const thread = await get("/admin/support-requests/supreq_01")
      expect(thread.status).toBe(200)
      expect(desk.seen.at(-1)?.path).toBe(`${SUPPORT_DESK_PATHS.thread}?id=supreq_01`)

      desk.state.status = 500
      const down = await get("/admin/support-requests")
      expect(down.data).toMatchObject({ connection: "unavailable" })
    })

    it("is the owner's alone", async () => {
      managed(true)
      const admin = await createAdminUser(http, getContainer(), "admin")
      const list = await get("/admin/support-requests", admin.plain)
      expect(list.status).toBe(403)
      const made = await post(
        "/admin/support-requests",
        { subject: "Kargo", category: "shipping", body: "Merhaba" },
        admin.plain
      )
      expect(made.status).toBe(403)
      expect(desk.seen).toHaveLength(0)
    })
  },
})
