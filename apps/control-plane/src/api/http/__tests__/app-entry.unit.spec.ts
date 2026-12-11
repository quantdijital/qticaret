import { createHmac } from "node:crypto"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  SIGNED_REQUEST_HEADERS,
  createMemoryStore,
  generateEd25519KeyPair,
  parseSigningKey,
} from "@qticaret/server-kit"
import { APP_ENTRY_SIGN_IN_FAILED, SHOP_APP_SIGN_IN_PATH } from "@qticaret/types/control-plane"
import { APP_ENTRY_SIGN_IN_MIN_MS } from "../../../lib/app-entry/sign-in"
import type { EntryTarget } from "../../../lib/app-entry/shops"
import { CP_RATE_LIMIT_PROFILES } from "../../../lib/rate-limit-profiles"
import { POST as signIn } from "../../public/app-entry/sign-in/route"
import { appEntryEmailOf, appEntryGate } from "../app-entry"
import { rateLimit } from "../rate-limit"

const STAFF = "sahip@atolye.test"
const PASSWORD = "Gizli-Sifre-9"
const KEY = Buffer.alloc(32, 3)
const keyed = (value: string) => createHmac("sha256", KEY).update(value).digest("hex")
const handoff = (n: number) => `qth1.${String(n).repeat(43).slice(0, 43)}`

const target = (code: string, port: number): EntryTarget => ({
  tenantId: `ten_${code}`,
  apiBase: `http://127.0.0.1:${String(port)}`,
  shop: { code, name: code.toUpperCase(), panel_url: `https://${code}.platform.example` },
})
// The address's shops in the directory, per test
let targets: EntryTarget[] = []
const signer = parseSigningKey(generateEd25519KeyPair().seed, "test")

// A test key only (the limits' and the audit row's keyed hashes); the rest of the env unused here
jest.mock("../../../lib/env", () => {
  const actual: object = jest.requireActual("../../../lib/env")
  return { ...actual, parseEnv: () => ({ CP_HASH_KEY: "a".repeat(64), NODE_ENV: "test" }) }
})
jest.mock("../../../lib/app-entry/email-hash", () => ({
  directoryEmailHash: (email: string) => keyed(email.trim().toLowerCase()),
  auditKeyOf: (emailHash: string) => emailHash.slice(0, 24),
}))
jest.mock("../../../lib/app-entry/shops", () => ({
  entryTargetsOf: (_container: unknown, emailHash: string) =>
    Promise.resolve(emailHash === keyed(STAFF) ? targets : []),
}))
jest.mock("../../../lib/vault/signing", () => ({
  withActiveSigner: (_container: unknown, use: (s: typeof signer) => Promise<unknown>) =>
    use(signer),
}))

/** What each fake shop answers, by port; every call is kept. */
let shopAnswers: Record<string, () => Promise<Response>> = {}
const calls: { url: string; init: RequestInit }[] = []
const json = (status: number, body: unknown) =>
  Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    })
  )

beforeEach(() => {
  calls.length = 0
  logs.length = 0
  audit.record.mockClear()
  global.fetch = jest.fn((url: string | URL | Request, init?: RequestInit) => {
    const href = typeof url === "string" ? url : url instanceof URL ? url.href : url.url
    calls.push({ url: href, init: init ?? {} })
    const answer = shopAnswers[new URL(href).port]
    return answer ? answer() : Promise.reject(new TypeError("fetch failed"))
  })
})

const logs: string[] = []
const logger = {
  info: (line: string) => logs.push(line),
  warn: (line: string) => logs.push(line),
  error: (line: string) => logs.push(line),
}
const audit = { record: jest.fn(() => Promise.resolve({})) }

function request(fields: { method?: string; body?: unknown; ip?: string; origin?: string } = {}) {
  return {
    originalUrl: "/public/app-entry/sign-in",
    method: fields.method ?? "POST",
    body: fields.body,
    ip: fields.ip ?? "203.0.113.7",
    socket: {},
    headers: fields.origin === undefined ? {} : { origin: fields.origin },
    scope: { resolve: (name: string) => (name === "cp_audit" ? audit : logger) },
  } as unknown as MedusaRequest
}

function response() {
  const headers = new Map<string, string>()
  const state: { status?: number; body?: unknown; ended?: boolean } = {}
  const res = {
    headersSent: false,
    setHeader: (name: string, value: string) => headers.set(name.toLowerCase(), value),
    removeHeader: (name: string) => headers.delete(name.toLowerCase()),
    status(code: number) {
      state.status = code
      return res
    },
    json(body: unknown) {
      state.body = body
      return res
    },
    end() {
      state.ended = true
      return res
    },
  }
  return { res: res as unknown as MedusaResponse, headers, state }
}

type Handler = (req: MedusaRequest, res: MedusaResponse, next: () => void) => unknown

async function run(handler: Handler, req: MedusaRequest) {
  const out = response()
  const next = jest.fn()
  const startedAt = Date.now()
  await handler(req, out.res, next)
  return { ...out, next, ms: Date.now() - startedAt }
}

const APP = ["capacitor://localhost", "https://localhost"] as const

describe("the entry gate's switch and CORS (adr/0094 Ek 2026-12-11 §5)", () => {
  it("answers 404 while STAFF_APP_ORIGINS is unset", async () => {
    const out = await run(
      appEntryGate(() => null),
      request({ origin: APP[0] })
    )
    expect(out.state.status).toBe(404)
    expect(out.next).not.toHaveBeenCalled()
  })

  it("lets the app's origins through, credentials never allowed", async () => {
    for (const origin of APP) {
      const out = await run(
        appEntryGate(() => APP),
        request({ origin })
      )
      expect(out.next).toHaveBeenCalled()
      expect(out.headers.get("access-control-allow-origin")).toBe(origin)
      expect(out.headers.has("access-control-allow-credentials")).toBe(false)
    }
  })

  it("answers the app's preflight itself, and refuses every other origin", async () => {
    const preflight = await run(
      appEntryGate(() => APP),
      request({ method: "OPTIONS", origin: APP[0] })
    )
    expect(preflight.state).toMatchObject({ status: 204, ended: true })
    expect(preflight.headers.get("access-control-allow-methods")).toBe("POST")
    for (const origin of ["https://evil.example", "null", "http://localhost"]) {
      const out = await run(
        appEntryGate(() => APP),
        request({ origin })
      )
      expect(out.state.status).toBe(403)
      expect(out.headers.has("access-control-allow-origin")).toBe(false)
      expect(out.next).not.toHaveBeenCalled()
    }
  })

  it("lets a request without an Origin (the app's native HTTP) through", async () => {
    const out = await run(
      appEntryGate(() => ["https://localhost"]),
      request()
    )
    expect(out.next).toHaveBeenCalled()
    expect(out.headers.has("access-control-allow-origin")).toBe(false)
  })
})

describe("the sign-in's limits (adr/0094 Ek 2026-12-11b)", () => {
  it("takes ten tries an hour at one e-mail, from any address, known or not", async () => {
    for (const email of [STAFF, "kimse@baska.test"]) {
      const store = createMemoryStore()
      const limit = rateLimit(() => CP_RATE_LIMIT_PROFILES.app_entry_sign_in_email, {
        identity: appEntryEmailOf,
        store: () => store,
      })
      const statuses: (number | undefined)[] = []
      for (let i = 0; i < 11; i++) {
        const out = await run(limit, request({ body: { email }, ip: `198.51.100.${String(i)}` }))
        statuses.push(out.next.mock.calls.length > 0 ? 200 : out.state.status)
      }
      expect(statuses.slice(0, 10).every((status) => status === 200)).toBe(true)
      expect(statuses[10]).toBe(429)
    }
  })

  it("holds one address to twenty tries in 15 minutes, whatever e-mails it names", async () => {
    const store = createMemoryStore()
    const limit = rateLimit(() => CP_RATE_LIMIT_PROFILES.app_entry_sign_in, { store: () => store })
    for (let i = 0; i < 20; i++) {
      const body = { email: `p${String(i)}@x.test` }
      expect((await run(limit, request({ body }))).next).toHaveBeenCalled()
    }
    expect((await run(limit, request({ body: { email: "late@x.test" } }))).state.status).toBe(429)
  })
})

describe("POST /public/app-entry/sign-in", () => {
  jest.setTimeout(30_000)
  const body = (email = STAFF, password = PASSWORD) => ({ email, password })
  const failed = { type: "unauthorized", message: APP_ENTRY_SIGN_IN_FAILED }

  it("answers an unknown address and a wrong password alike, after the same minimum time", async () => {
    targets = [target("atolye", 9201)]
    shopAnswers = { "9201": () => json(401, { message: "staff_app.sign_in_failed" }) }
    const unknown = await run(signIn, request({ body: body("kimse@baska.test") }))
    const wrong = await run(signIn, request({ body: body(STAFF, "yanlis") }))
    for (const out of [unknown, wrong]) {
      expect(out.state).toEqual({ status: 401, body: failed })
      expect(out.ms).toBeGreaterThanOrEqual(APP_ENTRY_SIGN_IN_MIN_MS - 5)
      expect(out.headers.get("cache-control")).toBe("no-store")
    }
    // The unknown address asked no shop; the known one asked its shop, signed, once
    expect(calls).toHaveLength(1)
  })

  it("signs one shop's answer in: its handoff, nothing asked", async () => {
    targets = [target("atolye", 9201)]
    shopAnswers = { "9201": () => json(200, { handoff: handoff(1), mfa_required: false }) }
    const out = await run(signIn, request({ body: body() }))
    expect(out.state.status ?? 200).toBe(200)
    expect(out.state.body).toEqual({
      shops: [{ ...targets[0]?.shop, handoff: handoff(1), mfa_required: false }],
    })
    // Signed for that shop, over its internal address, the password in the body only
    const call = calls[0]
    expect(call?.url).toBe(`http://127.0.0.1:9201${SHOP_APP_SIGN_IN_PATH}`)
    const headers = call?.init.headers as Record<string, string>
    expect(headers[SIGNED_REQUEST_HEADERS.tenant]).toBe("ten_atolye")
    expect(headers[SIGNED_REQUEST_HEADERS.keyId]).toBe(signer.kid)
    expect(call?.init.redirect).toBe("manual")
    expect(JSON.parse(call?.init.body as string)).toEqual(body())
    expect(call?.url).not.toContain(PASSWORD)
  })

  it("lists only the shops whose password matched, with each one's 2FA need", async () => {
    targets = [target("atolye", 9201), target("bicak", 9202), target("cakmak", 9203)]
    shopAnswers = {
      "9201": () => json(200, { handoff: handoff(1), mfa_required: false }),
      "9202": () => json(401, { message: "staff_app.sign_in_failed" }),
      "9203": () => json(200, { handoff: handoff(3), mfa_required: true }),
    }
    const out = await run(signIn, request({ body: body() }))
    const shops = (out.state.body as { shops: { code: string; mfa_required: boolean }[] }).shops
    expect(shops.map((shop) => [shop.code, shop.mfa_required])).toEqual([
      ["atolye", false],
      ["cakmak", true],
    ])
    expect(calls).toHaveLength(3)
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "cp.app_entry.signed_in",
        changes: { candidates: 3, signed_in: 2, refused: 1, errors: 0 },
      })
    )
  })

  it("answers the same 401 when no shop answers, or answers out of contract", async () => {
    targets = [target("atolye", 9201), target("bicak", 9202), target("cakmak", 9203)]
    shopAnswers = {
      // 9201 unreachable (no answer set)
      "9202": () => json(200, { handoff: "not-a-handoff", mfa_required: false }),
      "9203": () => json(401, { message: "signature.invalid" }),
    }
    const out = await run(signIn, request({ body: body() }))
    expect(out.state).toEqual({ status: 401, body: failed })
    expect(logs.join("\n")).toContain("cp.app_entry_shop_unanswered")
    expect(logs.join("\n")).toContain("signature_refused")
  })

  it("never asks a shop outside the platform's network", async () => {
    targets = [{ ...target("atolye", 9201), apiBase: "https://evil.example" }]
    const out = await run(signIn, request({ body: body() }))
    expect(out.state.status).toBe(401)
    expect(calls).toHaveLength(0)
  })

  it("never logs or audits the address or the password", async () => {
    targets = [target("atolye", 9201)]
    shopAnswers = { "9201": () => json(200, { handoff: handoff(1), mfa_required: false }) }
    await run(signIn, request({ body: body() }))
    const written = logs.join("\n") + JSON.stringify(audit.record.mock.calls)
    expect(written).not.toContain(STAFF)
    expect(written).not.toContain(PASSWORD)
    expect(written).not.toContain(handoff(1))
  })

  it("refuses a malformed body without asking anyone", async () => {
    for (const wrong of [
      {},
      { email: STAFF },
      { email: "x", password: PASSWORD },
      { email: STAFF, password: "" },
      { email: STAFF, password: PASSWORD, extra: 1 },
    ]) {
      expect((await run(signIn, request({ body: wrong }))).state.status).toBe(400)
    }
    expect(calls).toHaveLength(0)
  })
})
