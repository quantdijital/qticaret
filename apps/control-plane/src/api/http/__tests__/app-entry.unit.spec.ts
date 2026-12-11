import { createHmac } from "node:crypto"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { createMemoryStore } from "@qticaret/server-kit"
import { APP_ENTRY_CODE_INVALID } from "@qticaret/types/control-plane"
import { createMemoryEntryCodeStore } from "../../../lib/app-entry/code-store"
import { APP_ENTRY_MIN_MS } from "../../../lib/app-entry/codes"
import { CP_RATE_LIMIT_PROFILES } from "../../../lib/rate-limit-profiles"
import { POST as requestCode } from "../../public/app-entry/code/route"
import { POST as listShops } from "../../public/app-entry/shops/route"
import { appEntryEmailOf, appEntryGate } from "../app-entry"
import { rateLimit } from "../rate-limit"

const STAFF = "sahip@atolye.test"
const SHOP = { code: "atolye", name: "Atölye", panel_url: "https://atolye.platform.example" }
const KEY = Buffer.alloc(32, 3)
const keyed = (value: string) => createHmac("sha256", KEY).update(value).digest("hex")

const codeStore = createMemoryEntryCodeStore()
const mailed: { to: string; text: string }[] = []

// A test key only (the limits' and the audit row's keyed hashes); the rest of the env unused here
jest.mock("../../../lib/env", () => {
  const actual: object = jest.requireActual("../../../lib/env")
  return { ...actual, parseEnv: () => ({ CP_HASH_KEY: "a".repeat(64), NODE_ENV: "test" }) }
})
jest.mock("../../../lib/app-entry/email-hash", () => ({
  directoryEmailHash: (email: string) => keyed(email.trim().toLowerCase()),
  entryCodeHash: (emailHash: string, code: string) => keyed(`${emailHash}:${code}`),
  auditKeyOf: (emailHash: string) => emailHash.slice(0, 24),
}))
jest.mock("../../../lib/app-entry/code-store", () => {
  const actual: object = jest.requireActual("../../../lib/app-entry/code-store")
  return { ...actual, entryCodeStore: () => codeStore }
})
jest.mock("../../../lib/app-entry/shops", () => ({
  entryShopsOf: (_container: unknown, emailHash: string) =>
    Promise.resolve(emailHash === keyed(STAFF) ? [SHOP] : []),
}))
jest.mock("../../../lib/mail/transport", () => ({
  emailTransport: () => ({
    name: "mailpit",
    send: (email: { to: string; text: string }) => {
      mailed.push({ to: email.to, text: email.text })
      return Promise.resolve()
    },
  }),
}))

const logs: string[] = []
const logger = {
  info: (line: string) => logs.push(line),
  warn: (line: string) => logs.push(line),
  error: (line: string) => logs.push(line),
}
const audit = { record: jest.fn(() => Promise.resolve({})) }

function request(fields: { method?: string; body?: unknown; ip?: string; origin?: string } = {}) {
  return {
    originalUrl: "/public/app-entry/code",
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

const flush = () => new Promise((resolve) => setImmediate(resolve))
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

describe("the entry gate's limits", () => {
  it("sends at most three codes an hour to one e-mail, from any address", async () => {
    const store = createMemoryStore()
    const limit = rateLimit(() => CP_RATE_LIMIT_PROFILES.app_entry_code, {
      identity: appEntryEmailOf,
      store: () => store,
    })
    const statuses: (number | undefined)[] = []
    for (let i = 0; i < 4; i++) {
      const out = await run(
        limit,
        request({ body: { email: STAFF }, ip: `198.51.100.${String(i)}` })
      )
      statuses.push(out.next.mock.calls.length > 0 ? 200 : out.state.status)
    }
    expect(statuses).toEqual([200, 200, 200, 429])
  })

  it("holds one address to twenty code requests an hour and thirty tries in 15 minutes", async () => {
    const store = createMemoryStore()
    const codes = rateLimit(() => CP_RATE_LIMIT_PROFILES.app_entry_code, {
      identity: appEntryEmailOf,
      store: () => store,
    })
    const tries = rateLimit(() => CP_RATE_LIMIT_PROFILES.app_entry_shops, { store: () => store })
    for (let i = 0; i < 20; i++) {
      const out = await run(codes, request({ body: { email: `p${String(i)}@x.test` } }))
      expect(out.next).toHaveBeenCalled()
    }
    expect((await run(codes, request({ body: { email: "late@x.test" } }))).state.status).toBe(429)
    for (let i = 0; i < 30; i++) {
      expect((await run(tries, request())).next).toHaveBeenCalled()
    }
    expect((await run(tries, request())).state.status).toBe(429)
  })
})

describe("the entry gate's routes", () => {
  jest.setTimeout(20_000)

  it("answers a known and an unknown address alike, after the same minimum time", async () => {
    mailed.length = 0
    const known = await run(requestCode, request({ body: { email: STAFF } }))
    const unknown = await run(requestCode, request({ body: { email: "kimse@baska.test" } }))
    for (const out of [known, unknown]) {
      expect(out.state).toEqual({ status: 202, body: { sent: true } })
      expect(out.ms).toBeGreaterThanOrEqual(APP_ENTRY_MIN_MS - 5)
      expect(out.headers.get("cache-control")).toBe("no-store")
    }
    await flush()
    // Only the shop's staff got a code; nothing logged names the address or the code
    expect(mailed).toHaveLength(1)
    expect(mailed[0]?.to).toBe(STAFF)
    const code = /(\d{6})/.exec(mailed[0]?.text ?? "")?.[1] ?? ""
    expect(code).toMatch(/^\d{6}$/)
    expect(logs.join("\n")).not.toContain(STAFF)
    expect(logs.join("\n")).not.toContain(code)
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain(STAFF)

    const wrong = await run(
      listShops,
      request({ body: { email: STAFF, code: code === "000000" ? "000001" : "000000" } })
    )
    const never = await run(listShops, request({ body: { email: "kimse@baska.test", code } }))
    for (const out of [wrong, never]) {
      expect(out.state.status).toBe(400)
      expect(out.state.body).toEqual({ type: "invalid_data", message: APP_ENTRY_CODE_INVALID })
      expect(out.ms).toBeGreaterThanOrEqual(APP_ENTRY_MIN_MS - 5)
    }
    const right = await run(listShops, request({ body: { email: STAFF, code } }))
    // res.json() alone: Express's default 200
    expect(right.state.status ?? 200).toBe(200)
    expect(right.state.body).toEqual({ shops: [SHOP] })
    // Used once
    const again = await run(listShops, request({ body: { email: STAFF, code } }))
    expect(again.state.status).toBe(400)
  })

  it("refuses a malformed body without reading anything", async () => {
    for (const body of [{}, { email: "x" }, { email: STAFF, extra: 1 }]) {
      expect((await run(requestCode, request({ body }))).state.status).toBe(400)
    }
    for (const body of [
      { email: STAFF },
      { email: STAFF, code: "12345" },
      { email: STAFF, code: "abcdef" },
    ]) {
      expect((await run(listShops, request({ body }))).state.status).toBe(400)
    }
  })
})
