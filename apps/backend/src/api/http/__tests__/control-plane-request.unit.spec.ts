import type { MedusaRequest } from "@medusajs/framework/http"
import {
  MemoryNonceStore,
  privateKeyFromSeed,
  rawPublicKey,
  signRequest,
  signerFromPrivateKey,
} from "@qticaret/server-kit"
import type { NonceStore } from "@qticaret/server-kit"
import { SHOP_APP_SIGN_IN_PATH } from "@qticaret/types/control-plane"
import {
  TENANT_ID,
  TEST_ONLY_CP_SEED,
  TEST_ONLY_TENANT_SEED,
} from "@qticaret/types/control-plane/testing"
import { logger } from "../../../lib/logging"
import { requireControlPlaneRequest } from "../control-plane-request"
import { fakeResponse } from "./fakes"

/**
 * The control plane's signed requests to the shop (adr/0061 §3.2; the
 * one-step sign-in, adr/0094 Ek 2026-12-11b): only the control plane's
 * key, for this shop, over the exact bytes, once.
 */

const cp = signerFromPrivateKey(privateKeyFromSeed(TEST_ONLY_CP_SEED))
// A key the shop does not trust (the test-only tenant key stands in for anyone's)
const stranger = signerFromPrivateKey(privateKeyFromSeed(TEST_ONLY_TENANT_SEED))

const ENV = {
  CONTROL_PLANE_PUBLIC_KEYS: rawPublicKey(cp.privateKey).toString("base64url"),
  TENANT_ID,
} as unknown as NodeJS.ProcessEnv

const BODY = JSON.stringify({ email: "member@example.com", password: "not-a-real-one" })

function request(fields: {
  body?: string
  headers?: Record<string, string>
  contentType?: string
  path?: string
}) {
  return {
    method: "POST",
    path: fields.path ?? SHOP_APP_SIGN_IN_PATH,
    originalUrl: fields.path ?? SHOP_APP_SIGN_IN_PATH,
    headers: { "content-type": fields.contentType ?? "application/json", ...fields.headers },
    rawBody: Buffer.from(fields.body ?? BODY),
  } as unknown as MedusaRequest
}

const signed = (fields: { signer?: typeof cp; tenantId?: string; body?: string } = {}) =>
  signRequest({
    method: "POST",
    path: SHOP_APP_SIGN_IN_PATH,
    tenantId: fields.tenantId ?? TENANT_ID,
    body: fields.body ?? BODY,
    signer: fields.signer ?? cp,
  })

async function guard(
  req: MedusaRequest,
  options: { env?: NodeJS.ProcessEnv; nonces?: NonceStore } = {}
) {
  const nonces = options.nonces ?? new MemoryNonceStore()
  const response = fakeResponse()
  const next = jest.fn()
  await requireControlPlaneRequest({ env: options.env ?? ENV, nonces: () => nonces })(
    req,
    response.res,
    next
  )
  const body = response.body() as { message?: string } | undefined
  return { passed: next.mock.calls.length === 1, status: response.status(), key: body?.message }
}

beforeEach(() => {
  jest.spyOn(logger, "info").mockImplementation(() => undefined)
  jest.spyOn(logger, "error").mockImplementation(() => undefined)
})

afterEach(() => {
  jest.restoreAllMocks()
})

describe("requireControlPlaneRequest", () => {
  it("lets the control plane's signed request for this shop through", async () => {
    await expect(guard(request({ headers: signed() }))).resolves.toMatchObject({ passed: true })
  })

  it("answers 404 on an unmanaged shop (no keys)", async () => {
    const outcome = await guard(request({ headers: signed() }), {
      env: {},
    })

    expect(outcome).toEqual({ passed: false, status: 404, key: "control_plane.unmanaged" })
  })

  it("refuses an unsigned request and malformed headers alike", async () => {
    const unsigned = await guard(request({}))
    const malformed = await guard(
      request({ headers: { ...signed(), "x-qt-signature": "not-base64url!" } })
    )

    expect(unsigned).toEqual({ passed: false, status: 401, key: "signature.malformed" })
    expect(malformed).toEqual({ passed: false, status: 401, key: "signature.malformed" })
  })

  it("refuses a body that is not JSON before any signature is read", async () => {
    const outcome = await guard(request({ headers: signed(), contentType: "text/plain" }))

    expect(outcome).toMatchObject({ passed: false, status: 400 })
  })

  it("answers an unknown key and a wrong signature alike", async () => {
    const unknownKey = await guard(request({ headers: signed({ signer: stranger }) }))
    // Signed over other bytes than those received
    const tampered = await guard(
      request({ headers: signed(), body: BODY.replace("not-a-real-one", "another") })
    )

    expect(unknownKey).toEqual({ passed: false, status: 401, key: "signature.invalid" })
    expect(tampered).toEqual({ passed: false, status: 401, key: "signature.invalid" })
  })

  it("refuses a request signed for another shop", async () => {
    const outcome = await guard(request({ headers: signed({ tenantId: "ten_another_shop" }) }))

    expect(outcome).toEqual({ passed: false, status: 403, key: "control_plane.wrong_tenant" })
  })

  it("refuses a request signed for another path", async () => {
    const outcome = await guard(request({ headers: signed(), path: "/hooks/control-plane/plan" }))

    expect(outcome).toEqual({ passed: false, status: 401, key: "signature.invalid" })
  })

  it("refuses the same request a second time (its nonce)", async () => {
    const nonces = new MemoryNonceStore()
    const headers = signed()

    const first = await guard(request({ headers }), { nonces })
    const again = await guard(request({ headers }), { nonces })

    expect(first.passed).toBe(true)
    expect(again).toEqual({ passed: false, status: 401, key: "signature.replayed" })
  })

  it("refuses when the nonce store fails, never lets the request through", async () => {
    const failing: NonceStore = { claim: () => Promise.reject(new Error("redis down")) }

    const outcome = await guard(request({ headers: signed() }), { nonces: failing })

    expect(outcome).toEqual({ passed: false, status: 503, key: "control_plane.unavailable" })
  })
})
