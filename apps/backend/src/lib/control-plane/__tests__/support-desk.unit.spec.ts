import {
  MemoryNonceStore,
  privateKeyFromSeed,
  signerFromPrivateKey,
  verifySignedRequest,
} from "@qticaret/server-kit"
import { SUPPORT_DESK_PATHS } from "@qticaret/types/control-plane"
import { FIXED_NOW, TENANT_ID, TEST_ONLY_TENANT_SEED } from "@qticaret/types/control-plane/testing"
import { listSupportRequests, openSupportRequest, readSupportThread } from "../support-desk"

/** adr/0061 Ek "Destek talepleri": the shop's signed calls to the support desk. */

const shop = signerFromPrivateKey(privateKeyFromSeed(TEST_ONLY_TENANT_SEED))
const ENDPOINT = { url: "http://control-plane.internal:9100", tenantId: TENANT_ID, signer: shop }
const now = () => FIXED_NOW

const SUMMARY = {
  id: "supreq_01",
  number: 7,
  subject: "Kargo etiketi",
  category: "shipping",
  state: "waiting_shop",
  created_at: "2026-11-30T10:00:00.000Z",
  last_message_at: "2026-11-30T11:00:00.000Z",
  unread: 1,
}

function controlPlane(answer: () => Response) {
  const received: { url: string; init: RequestInit }[] = []
  const fetch = (url: string, init: RequestInit) => {
    received.push({ url, init })
    return Promise.resolve(answer())
  }
  return { fetch, received }
}

const json = (body: unknown, status: number) => new Response(JSON.stringify(body), { status })
const author = { id: "user_01OWNER", name: "Deniz Yılmaz" }

describe("the shop's support desk calls", () => {
  it("opens a request signed over its exact body, naming no shop", async () => {
    const { fetch, received } = controlPlane(() => json({ request: SUMMARY }, 201))
    const result = await openSupportRequest(
      { subject: "Kargo etiketi", category: "shipping", body: "Merhaba", author },
      { endpoint: ENDPOINT, fetch, now }
    )
    expect(result).toMatchObject({ kind: "ok", value: { request: { id: "supreq_01" } } })
    const [sent] = received
    if (sent === undefined || typeof sent.init.body !== "string") {
      throw new Error("nothing was sent")
    }
    expect(sent.url).toBe(`${ENDPOINT.url}${SUPPORT_DESK_PATHS.requests}`)
    expect(sent.init).toMatchObject({ method: "POST", redirect: "error" })
    expect(JSON.parse(sent.init.body)).not.toHaveProperty("tenant_id")
    const verified = await verifySignedRequest(
      {
        method: "POST",
        path: SUPPORT_DESK_PATHS.requests,
        headers: sent.init.headers as Record<string, string>,
        body: Buffer.from(sent.init.body),
      },
      { publicKey: () => shop.privateKey, nonces: new MemoryNonceStore(), now }
    )
    expect(verified).toMatchObject({ ok: true, tenantId: TENANT_ID })
  })

  it("sends nothing the contract refuses", async () => {
    const { fetch, received } = controlPlane(() => json({}, 500))
    const result = await openSupportRequest(
      { subject: "Satır\nsatır", category: "shipping", body: "Merhaba", author },
      { endpoint: ENDPOINT, fetch, now }
    )
    expect(result).toEqual({ kind: "refused", key: "support.invalid" })
    expect(await readSupportThread("../x", { endpoint: ENDPOINT, fetch, now })).toEqual({
      kind: "refused",
      key: "support.invalid",
    })
    expect(received).toHaveLength(0)
  })

  it("signs a thread's read with its query, and reads a newer answer open", async () => {
    const { fetch, received } = controlPlane(() =>
      json({ request: { ...SUMMARY, priority: "high" }, messages: [] }, 200)
    )
    const result = await readSupportThread("supreq_01", { endpoint: ENDPOINT, fetch, now })
    expect(result.kind).toBe("ok")
    expect(received[0]?.url).toBe(`${ENDPOINT.url}${SUPPORT_DESK_PATHS.thread}?id=supreq_01`)
    if (result.kind === "ok") {
      expect(result.value.request).not.toHaveProperty("priority")
    }
  })

  it("is unmanaged without a control plane, and tells refusals from failures", async () => {
    expect(await listSupportRequests({ endpoint: null })).toEqual({ kind: "unmanaged" })
    const closed = controlPlane(() => json({ message: "support.closed" }, 409))
    expect(await listSupportRequests({ endpoint: ENDPOINT, fetch: closed.fetch, now })).toEqual({
      kind: "refused",
      key: "support.closed",
    })
    // An older control plane without the route
    const missing = controlPlane(() => json({ message: "errors.not_found" }, 404))
    expect(await listSupportRequests({ endpoint: ENDPOINT, fetch: missing.fetch, now })).toEqual({
      kind: "unavailable",
      code: "http_404",
    })
    const down = {
      fetch: () => Promise.reject(new Error("connect ECONNREFUSED")),
    }
    expect(await listSupportRequests({ endpoint: ENDPOINT, fetch: down.fetch, now })).toEqual({
      kind: "unavailable",
      code: "unreachable",
    })
    const shape = controlPlane(() => json({ requests: "x" }, 200))
    expect(await listSupportRequests({ endpoint: ENDPOINT, fetch: shape.fetch, now })).toEqual({
      kind: "unavailable",
      code: "answer_shape",
    })
  })
})
