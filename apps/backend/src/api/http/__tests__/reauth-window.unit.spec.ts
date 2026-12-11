import type { MedusaRequest } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { logger } from "../../../lib/logging"
import { createMemoryStore } from "../../../lib/security/rate-limit"
import {
  APP_REAUTH_WINDOW_MS,
  REAUTH_WINDOW_MS,
  createMemoryReauthWindowStore,
} from "../../../lib/staff/reauth-window"
import { requireReauth, requireStrictReauth } from "../reauth"
import { reauthNote } from "../reauth-mark"
import { endReauthWindows, endSessionWindow, windowBindingOf } from "../reauth-window"
import { fakeRequest, fakeResponse } from "./fakes"

let now = 0
const counters = createMemoryStore(() => now)
let windows = createMemoryReauthWindowStore()

jest.mock("../rate-limit", () => ({ sharedRateLimitStore: () => counters }))
jest.mock("../../../lib/staff/reauth-window", () => {
  const actual = jest.requireActual<Record<string, unknown>>("../../../lib/staff/reauth-window")
  return { ...actual, reauthWindowStore: () => windows }
})

// Throwaway values for these fakes only
const PASSWORD = "dogru-sifre-1"
const CODE = "482913"
const RECOVERY = "ABCD-EFGH-1234"

interface Fake {
  headers?: Record<string, string>
  factor?: boolean
  sid?: string | null
  user?: string
  /** Runs while the password is being checked: a change made meanwhile. */
  duringProof?: () => Promise<void>
}

function request(fake: Fake) {
  const { headers = {}, factor = false, sid = "sess_1", user = "user_1", duringProof } = fake
  const auth = {
    listAuthMfa: () => Promise.resolve(factor ? [{ id: "mfa_1" }] : []),
    authenticate: async (_provider: string, { body }: { body: { password: string } }) => {
      await duringProof?.()
      return body.password === PASSWORD
        ? { success: true, authIdentity: { id: `authid_${user}` } }
        : { success: false }
    },
    createAuthMfaChallenge: () => Promise.resolve({ id: "chal_1" }),
    verifyAuthMfaChallenge: ({ code }: { code: string }) =>
      code === CODE || code === RECOVERY
        ? Promise.resolve()
        : Promise.reject(new Error("wrong code")),
  }
  const users = { listUsers: () => Promise.resolve([{ email: "sahip@example.com" }]) }
  const context = { actor_type: "user", actor_id: user, auth_identity_id: `authid_${user}` }
  return {
    ...fakeRequest({ path: "/admin/api-access" }),
    headers,
    auth_context: context,
    ...(sid === null ? {} : { session: { auth_context: context }, sessionID: sid }),
    scope: { resolve: (name: string) => (name === Modules.AUTH ? auth : users) },
  } as unknown as MedusaRequest
}

const byPassword = (secret = PASSWORD) => ({
  "x-reauth-method": "password",
  "x-reauth-secret": encodeURIComponent(secret),
})
const byCode = (method = "totp", secret = CODE) => ({
  "x-reauth-method": method,
  "x-reauth-secret": secret,
})

async function run(req: MedusaRequest, strict = false) {
  const response = fakeResponse()
  const next = jest.fn()
  await (strict ? requireStrictReauth() : requireReauth())(req, response.res, next)
  // A session's request is the dashboard's: the key comes in `code` (adr/0021)
  const body = response.body() as { message?: string; code?: string } | undefined
  return {
    status: next.mock.calls.length > 0 ? 0 : response.status(),
    message: body?.code ?? body?.message,
  }
}

beforeEach(() => {
  // A new person each test: the counters are theirs
  now += 24 * 60 * 60 * 1000 + 1
  jest.spyOn(Date, "now").mockImplementation(() => now)
  windows = createMemoryReauthWindowStore()
  jest.spyOn(logger, "warn").mockImplementation(() => undefined)
})

afterEach(() => {
  jest.restoreAllMocks()
})

describe("the step-up window (adr/0040 Ek 2026-12-07)", () => {
  it("asks no proof again in the same session for a quarter of an hour from the proof", async () => {
    expect((await run(request({ headers: byPassword() }))).status).toBe(0)
    now += 60_000
    expect(await run(request({}))).toMatchObject({ status: 0 })
    now += REAUTH_WINDOW_MS - 60_000 - 1
    expect((await run(request({}))).status).toBe(0)
    now += 1
    expect(await run(request({}))).toEqual({ status: 428, message: "staff.reauth_required" })
  })

  it("is not extended by use", async () => {
    await run(request({ headers: byPassword() }))
    for (let minute = 0; minute < 14; minute++) {
      now += 60_000
      expect((await run(request({}))).status).toBe(0)
    }
    now += 60_000
    expect((await run(request({}))).status).toBe(428)
  })

  it("belongs to its session and member: not another session, nor a bearer request", async () => {
    await run(request({ headers: byPassword() }))

    expect((await run(request({ sid: "sess_2" }))).status).toBe(428)
    expect((await run(request({ user: "user_2" }))).status).toBe(428)
    expect((await run(request({ sid: null }))).status).toBe(428)
    const bearer = request({ headers: { authorization: "Bearer abc" } })
    expect((await run(bearer)).status).toBe(428)
    expect(windowBindingOf(bearer)).toBeNull()
  })

  it("is opened by no proof without a session, and by no wrong proof", async () => {
    await run(request({ headers: byPassword(), sid: null }))
    await run(request({ headers: byPassword("yanlis") }))

    expect((await run(request({}))).status).toBe(428)
  })

  it("ends at sign-out, and with the member's password, 2FA or role change", async () => {
    await run(request({ headers: byPassword() }))
    const next = jest.fn()
    endSessionWindow(request({}), fakeResponse().res, next)
    await Promise.resolve()
    expect(next).toHaveBeenCalled()
    expect((await run(request({}))).status).toBe(428)

    await run(request({ headers: byPassword() }))
    await run(request({ headers: byPassword(), sid: "sess_2" }))
    await endReauthWindows("user_1")
    expect((await run(request({}))).status).toBe(428)
    expect((await run(request({ sid: "sess_2" }))).status).toBe(428)
  })
})

describe("a proof in flight while the member's windows close (review L3)", () => {
  it("passes its own request but opens no window", async () => {
    const proved = await run(
      request({
        headers: byPassword(),
        duringProof: async () => {
          now += 10
          await endReauthWindows("user_1")
          now += 10
        },
      })
    )

    expect(proved.status).toBe(0)
    expect((await run(request({}))).status).toBe(428)
  })

  it("leaves a proof begun after the closing its window", async () => {
    await endReauthWindows("user_1")
    now += 1
    await run(request({ headers: byPassword() }))

    expect((await run(request({}))).status).toBe(0)
  })
})

describe("how the request passed, for its audit entry (review L4)", () => {
  it("is a proof, then the window; nothing where none was asked", async () => {
    const proved = request({ headers: byPassword() })
    await run(proved)
    const covered = request({})
    await run(covered)
    const refused = request({})
    await run(refused, true)

    expect(reauthNote(proved)).toEqual({ reauth: "proof" })
    expect(reauthNote(covered)).toEqual({ reauth: "window" })
    expect(reauthNote(refused)).toEqual({})
  })
})

describe("strict changes", () => {
  it("ignore the window", async () => {
    await run(request({ headers: byCode(), factor: true }))

    expect((await run(request({ factor: true }))).status).toBe(0)
    expect((await run(request({ factor: true }), true)).status).toBe(428)
  })

  it("with 2FA on, take a code or a recovery code but never the password, uncounted", async () => {
    const password = await run(request({ headers: byPassword(), factor: true }), true)
    expect(password).toEqual({ status: 428, message: "staff.reauth_code_required" })
    expect((await run(request({ headers: byCode(), factor: true }), true)).status).toBe(0)
    const recovery = byCode("recovery_code", RECOVERY)
    expect((await run(request({ headers: recovery, factor: true }), true)).status).toBe(0)

    // Ten passwords refused as such lock nothing: a right code still passes
    for (let n = 0; n < 10; n++) {
      now += 7_000
      await run(request({ headers: byPassword(), factor: true }), true)
    }
    now += 7_000
    const later = byCode("recovery_code", RECOVERY)
    expect((await run(request({ headers: later, factor: true }), true)).status).toBe(0)
  })

  it("without 2FA, take the password every time", async () => {
    expect((await run(request({ headers: byPassword() }), true)).status).toBe(0)
    expect((await run(request({}), true)).status).toBe(428)
  })

  it("open the window for the ordinary changes after", async () => {
    await run(request({ headers: byCode(), factor: true }), true)

    expect((await run(request({ factor: true }))).status).toBe(0)
  })
})

describe("wrong proofs still lock with a window in play", () => {
  it("counts wrong passwords from a person with 2FA, and locks the right one after ten", async () => {
    for (let n = 0; n < 10; n++) {
      now += 7_000
      const wrong = await run(request({ headers: byPassword(`yanlis-${String(n)}`), factor: true }))
      expect(wrong.status).toBe(428)
    }
    now += 7_000

    expect(await run(request({ headers: byPassword(), factor: true }))).toMatchObject({
      status: 429,
      message: "staff.reauth_locked",
    })
    expect((await run(request({ factor: true }))).status).toBe(428)
  })
})

describe("the staff app's window (adr/0094 Ek 2026-12-11 §4)", () => {
  const APP_SESSION = "appses_01JAPPSESSIONAAAAAAAAAAAA"
  // A verified app token: Medusa puts its claims, the app session among them, in the auth context
  function appRequest(fake: Fake & { appSession?: string } = {}) {
    const req = request({
      ...fake,
      sid: null,
      headers: { ...fake.headers, authorization: "Bearer app-token" },
    }) as unknown as { auth_context: Record<string, unknown> }
    req.auth_context["qt_app_session"] = fake.appSession ?? APP_SESSION
    return req as unknown as MedusaRequest
  }

  it("lasts four hours from the proof for the app session, a quarter hour for the web", async () => {
    expect((await run(appRequest({ headers: byPassword() }))).status).toBe(0)
    expect((await run(request({ headers: byPassword() }))).status).toBe(0)
    now += REAUTH_WINDOW_MS
    expect((await run(request({}))).status).toBe(428)
    expect((await run(appRequest())).status).toBe(0)
    now += APP_REAUTH_WINDOW_MS - REAUTH_WINDOW_MS - 1
    expect((await run(appRequest())).status).toBe(0)
    now += 1
    expect(await run(appRequest())).toEqual({ status: 428, message: "staff.reauth_required" })
  })

  it("belongs to its app session: not another one, not the web session, not a plain bearer", async () => {
    await run(appRequest({ headers: byPassword() }))

    expect((await run(appRequest({ appSession: "appses_01JOTHERSESSIONAAAAAAAAAA" }))).status).toBe(
      428
    )
    expect((await run(appRequest({ user: "user_2" }))).status).toBe(428)
    expect((await run(request({}))).status).toBe(428)
    expect(windowBindingOf(appRequest())).toMatchObject({ userId: "user_1", kind: "app" })
  })

  it("never stands in for a strict proof, and ends with the member's windows", async () => {
    await run(appRequest({ headers: byPassword() }))
    expect((await run(appRequest({ factor: true }), true)).status).toBe(428)

    await endReauthWindows("user_1")
    expect((await run(appRequest())).status).toBe(428)
  })
})
