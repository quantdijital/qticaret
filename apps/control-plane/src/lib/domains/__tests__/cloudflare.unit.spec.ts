import {
  CLOUDFLARE_ANSWER_MAX_BYTES,
  CLOUDFLARE_TIMEOUT_MS,
  EdgeError,
  createEdgeClient,
  readHostname,
  readRecordSet,
} from "../cloudflare"
import type { Fetch } from "../cloudflare"

/** The Cloudflare for SaaS client (adr/0061 Ek 2026-12-11) against a fake API. */

// Not a secret: the fake API takes any token
const TOKEN = "t".repeat(40)
const ZONE = "0123456789abcdef0123456789abcdef"
const BASE = `https://api.cloudflare.com/client/v4/zones/${ZONE}/custom_hostnames`
const HOST = "www.oflazknife.com"

interface Sent {
  url: string
  method: string
  headers: Record<string, string>
  body: unknown
  redirect: string | undefined
  signal: AbortSignal | null | undefined
}

const ok = (result: unknown) => ({ success: true, errors: [], messages: [], result })
const refused = (code: number) => ({
  success: false,
  errors: [{ code, message: "no" }],
  messages: [],
  result: null,
})

const hostname = (changes: Record<string, unknown> = {}) => ({
  id: "ch_1",
  hostname: HOST,
  status: "pending",
  ssl: {
    id: "cert_1",
    type: "dv",
    method: "http",
    status: "pending_validation",
    validation_records: [
      { status: "pending", http_url: `http://${HOST}/.well-known/x`, http_body: "y" },
    ],
  },
  ownership_verification: { type: "txt", name: `_cf-custom-hostname.${HOST}`, value: "own-1" },
  ...changes,
})

/** A fake API: each call answered in turn; what was sent is kept. */
function fakeApi(...answers: { status?: number; body: unknown }[]): { fetch: Fetch; sent: Sent[] } {
  const sent: Sent[] = []
  const fetch: Fetch = (url, init) => {
    sent.push({
      url,
      method: init.method ?? "GET",
      headers: init.headers as Record<string, string>,
      body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
      redirect: init.redirect,
      signal: init.signal,
    })
    const answer = answers.shift() ?? { status: 500, body: {} }
    return Promise.resolve(
      new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 })
    )
  }
  return { fetch, sent }
}

const clientWith = (fetch: Fetch, sslMethod?: "http" | "txt") =>
  createEdgeClient({ token: TOKEN, zoneId: ZONE, fetch, ...(sslMethod ? { sslMethod } : {}) })

const codeOf = async (run: Promise<unknown>) => {
  try {
    await run
  } catch (error) {
    return error instanceof EdgeError ? [error.code, error.cloudflareCode] : String(error)
  }
  return null
}

describe("Cloudflare for SaaS: the custom hostname client", () => {
  it("makes a custom hostname with DV over HTTP and TLS 1.2 at least, when there is none", async () => {
    const api = fakeApi({ body: ok([]) }, { body: ok(hostname()) })
    const made = await clientWith(api.fetch).ensure(HOST)

    expect(made.created).toBe(true)
    expect(made.hostname).toEqual({
      id: "ch_1",
      hostname: HOST,
      status: "pending",
      ssl_status: "pending_validation",
      // The HTTP token is Cloudflare's to answer; only TXT records are kept for the owner
      records: [{ purpose: "ownership", name: `_cf-custom-hostname.${HOST}`, value: "own-1" }],
    })
    expect(api.sent.map((each) => [each.method, each.url])).toEqual([
      ["GET", `${BASE}?hostname=${HOST}`],
      ["POST", BASE],
    ])
    expect(api.sent[1]?.body).toEqual({
      hostname: HOST,
      ssl: { method: "http", type: "dv", settings: { min_tls_version: "1.2" } },
    })
    expect(api.sent[1]?.headers["authorization"]).toBe(`Bearer ${TOKEN}`)
  })

  it("asks for TXT validation when told to, and keeps its records", async () => {
    const txt = hostname({
      ssl: {
        method: "txt",
        status: "pending_validation",
        validation_records: [{ txt_name: `_acme-challenge.${HOST}`, txt_value: "abc" }],
      },
    })
    const api = fakeApi({ body: ok([]) }, { body: ok(txt) })
    const made = await clientWith(api.fetch, "txt").ensure(HOST)

    expect((api.sent[1]?.body as { ssl: { method: string } }).ssl.method).toBe("txt")
    expect(made.hostname.records[0]).toEqual({
      purpose: "certificate",
      name: `_acme-challenge.${HOST}`,
      value: "abc",
    })
  })

  it("takes the existing one instead of making a second (only the exact name counts)", async () => {
    const other = hostname({ id: "ch_0", hostname: `shop.${HOST}` })
    const api = fakeApi({ body: ok([other, hostname({ status: "active" })]) })
    const found = await clientWith(api.fetch).ensure(HOST)

    expect(found.created).toBe(false)
    expect(found.hostname.id).toBe("ch_1")
    expect(api.sent).toHaveLength(1)
  })

  it("takes one made meanwhile when Cloudflare says duplicate (1406)", async () => {
    const api = fakeApi(
      { body: ok([]) },
      { status: 409, body: refused(1406) },
      { body: ok([hostname()]) }
    )
    const found = await clientWith(api.fetch).ensure(HOST)
    expect(found).toMatchObject({ created: false, hostname: { id: "ch_1" } })
  })

  it("reads a hostname, and null once Cloudflare no longer has it", async () => {
    const active = hostname({ status: "active", ssl: { status: "active" } })
    const api = fakeApi({ body: ok(active) }, { status: 404, body: refused(1436) })
    const client = clientWith(api.fetch)

    expect(await client.get("ch_1")).toMatchObject({ status: "active", ssl_status: "active" })
    expect(await client.get("ch_1")).toBeNull()
    expect(api.sent[0]?.url).toBe(`${BASE}/ch_1`)
  })

  it("restarts validation by sending the same ssl back (PATCH)", async () => {
    const api = fakeApi({ body: ok(hostname()) })
    await clientWith(api.fetch).refresh("ch_1")
    expect(api.sent[0]).toMatchObject({
      method: "PATCH",
      url: `${BASE}/ch_1`,
      body: { ssl: { method: "http", type: "dv", settings: { min_tls_version: "1.2" } } },
    })
  })

  it("removes one; one already gone is fine; a refusal is not", async () => {
    const api = fakeApi(
      { body: ok({ id: "ch_1" }) },
      { status: 404, body: refused(1436) },
      { status: 400, body: refused(1000) }
    )
    const client = clientWith(api.fetch)

    await expect(client.remove("ch_1")).resolves.toBeUndefined()
    await expect(client.remove("ch_1")).resolves.toBeUndefined()
    expect(await codeOf(client.remove("ch_1"))).toEqual(["rejected", 1000])
    expect(api.sent[0]).toMatchObject({ method: "DELETE", url: `${BASE}/ch_1` })
  })

  it("removes one by its exact name when no id is kept; none found is fine", async () => {
    const other = hostname({ id: "ch_0", hostname: `shop.${HOST}` })
    const api = fakeApi(
      { body: ok([other, hostname()]) },
      { body: ok({ id: "ch_1" }) },
      { body: ok([other]) }
    )
    const client = clientWith(api.fetch)

    await expect(client.removeHostname(HOST)).resolves.toBeUndefined()
    await expect(client.removeHostname(HOST)).resolves.toBeUndefined()
    expect(api.sent.map((each) => [each.method, each.url])).toEqual([
      ["GET", `${BASE}?hostname=${encodeURIComponent(HOST)}`],
      ["DELETE", `${BASE}/ch_1`],
      ["GET", `${BASE}?hostname=${encodeURIComponent(HOST)}`],
    ])
  })

  it("names a refused token, a down API and a refused write by code, never the token", async () => {
    const denied = fakeApi({ status: 403, body: refused(10000) })
    const down = fakeApi({ status: 502, body: {} })
    const limited = fakeApi({ status: 429, body: {} })
    const refusedWrite = fakeApi({ body: ok([]) }, { status: 400, body: refused(1411) })

    const deniedError = await clientWith(denied.fetch)
      .get("ch_1")
      .catch((error: unknown) => error)
    expect(deniedError).toBeInstanceOf(EdgeError)
    expect((deniedError as EdgeError).code).toBe("unauthorized")
    expect((deniedError as Error).message).not.toContain(TOKEN)
    expect(await codeOf(clientWith(down.fetch).get("ch_1"))).toEqual(["unreachable", null])
    expect(await codeOf(clientWith(limited.fetch).get("ch_1"))).toEqual(["unreachable", null])
    expect(await codeOf(clientWith(refusedWrite.fetch).ensure(HOST))).toEqual(["rejected", 1411])
  })

  it("never follows a redirect, holds each call to ten seconds", async () => {
    const api = fakeApi({ body: ok(hostname()) })
    await clientWith(api.fetch).get("ch_1")
    expect(api.sent[0]?.redirect).toBe("error")
    expect(api.sent[0]?.signal).toBeInstanceOf(AbortSignal)
    expect(CLOUDFLARE_TIMEOUT_MS).toBe(10_000)

    const thrown: Fetch = () => Promise.reject(new TypeError("fetch failed"))
    expect(await codeOf(clientWith(thrown).get("ch_1"))).toEqual(["unreachable", null])
  })

  it("does not read an answer past its cap", async () => {
    const huge: Fetch = () =>
      Promise.resolve(new Response("x".repeat(CLOUDFLARE_ANSWER_MAX_BYTES + 1), { status: 200 }))
    expect(await codeOf(clientWith(huge).get("ch_1"))).toEqual(["rejected", null])
  })

  it("reads Cloudflare's rows defensively", () => {
    expect(readHostname(null)).toBeNull()
    expect(readHostname({ id: "ch_1" })).toBeNull()
    expect(readHostname({ id: "ch_1", hostname: "WWW.X.COM" })).toEqual({
      id: "ch_1",
      hostname: "www.x.com",
      status: "pending",
      ssl_status: null,
      records: [],
    })
    expect(readRecordSet(null)).toBeNull()
    expect(
      readRecordSet({
        items: [
          { purpose: "ownership", name: "a", value: "b" },
          { purpose: "other", name: "a", value: "b" },
          { purpose: "certificate", name: "", value: "b" },
        ],
      })
    ).toEqual({ items: [{ purpose: "ownership", name: "a", value: "b" }] })
  })
})
