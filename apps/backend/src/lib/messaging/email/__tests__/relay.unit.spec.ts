import {
  MemoryNonceStore,
  privateKeyFromSeed,
  rawPublicKey,
  signerFromPrivateKey,
  verifySignedRequest,
} from "@qticaret/server-kit"
import { EMAIL_RELAY_PATHS } from "@qticaret/types/control-plane"
import {
  TENANT_ID,
  TEST_ONLY_CP_SEED,
  TEST_ONLY_TENANT_SEED,
} from "@qticaret/types/control-plane/testing"
import { logger } from "../../../logging"
import { emailTransport } from ".."
import { RelayError, createRelayTransport, relayKeyOf, relayRequestOf } from "../relay"
import type { OutgoingEmail } from "../transports"

const shop = signerFromPrivateKey(privateKeyFromSeed(TEST_ONLY_TENANT_SEED))
const cp = signerFromPrivateKey(privateKeyFromSeed(TEST_ONLY_CP_SEED))
const ENDPOINT = { url: "http://cp.internal:9100", tenantId: TENANT_ID, signer: shop }

const EMAIL: OutgoingEmail = {
  from: { email: "siparis@shop.com.tr", name: "Shop" },
  to: "ayse@example.com",
  replyTo: null,
  subject: "Siparişiniz alındı",
  html: "<p>Merhaba</p>",
  text: "Merhaba",
  template: "order_placed",
  idempotencyKey: "order_placed:email:order_1",
  stream: "marketing",
  headers: {
    "List-Unsubscribe": "<https://api.shop.com.tr/u/abc>",
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  },
}

const answer = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }))

describe("the relay transport (docs/27 M1)", () => {
  it("posts the e-mail signed by the shop, its stream and unsubscribe pair kept", async () => {
    let seen: { url: string; init: RequestInit } | undefined
    const transport = createRelayTransport(ENDPOINT, {
      fetch: (url, init) => {
        seen = { url, init }
        return answer(200, { message_id: "ses-1" })
      },
    })
    expect(await transport.send(EMAIL)).toEqual({ id: "ses-1" })
    expect(seen?.url).toBe(`http://cp.internal:9100${EMAIL_RELAY_PATHS.send}`)
    const body = seen?.init.body as string
    expect(JSON.parse(body)).toMatchObject({
      stream: "marketing",
      to: "ayse@example.com",
      list_unsubscribe: EMAIL.headers,
      idempotency_key: "order_placed:email:order_1",
    })
    // The control plane's own check passes on what was sent
    const verified = await verifySignedRequest(
      {
        method: "POST",
        path: EMAIL_RELAY_PATHS.send,
        headers: Object.fromEntries(new Headers(seen?.init.headers).entries()),
        body: Buffer.from(body),
      },
      {
        publicKey: (kid, tenant) =>
          kid === shop.kid && tenant === TENANT_ID ? shop.privateKey : undefined,
        nonces: new MemoryNonceStore(),
      }
    )
    expect(verified.ok).toBe(true)
  })

  it.each([
    [409, "email_relay.suppressed", "suppressed", true],
    [403, "email_relay.domain_not_allowed", "domain_not_allowed", true],
    [403, "email_relay.unavailable_tenant", "unavailable_tenant", true],
    [402, "email_relay.credits_exhausted", "credits_exhausted", true],
    [423, "email_relay.paused", "paused", false],
    [429, "email_relay.daily_cap", "daily_cap", false],
    [503, "email_relay.unavailable", "unavailable", false],
    [401, "signature.invalid", "http_401", false],
  ])("reads %s %s as %s (final: %s)", async (status, message, code, final) => {
    const transport = createRelayTransport(ENDPOINT, {
      fetch: () => answer(status, { type: "refused", message }),
    })
    const error = await transport.send(EMAIL).catch((failure: unknown) => failure)
    expect(error).toBeInstanceOf(RelayError)
    expect((error as RelayError).code).toBe(code)
    expect((error as RelayError).final).toBe(final)
    expect((error as RelayError).suppressed).toBe(code === "suppressed")
  })

  it("treats an unreachable control plane as worth another try", async () => {
    const transport = createRelayTransport(ENDPOINT, {
      fetch: () => Promise.reject(new Error("ECONNREFUSED ayse@example.com")),
    })
    const error = (await transport.send(EMAIL).catch((failure: unknown) => failure)) as RelayError
    expect(error.code).toBe("unreachable")
    expect(error.final).toBe(false)
    // The underlying error (which may quote the request) is not kept
    expect(error.message).not.toContain("ayse")
  })

  it.each([
    [409, "email_relay.uncertain", "uncertain", true],
    [409, "email_relay.in_flight", "in_flight", false],
    [429, "email_relay.warmup_cap", "warmup_cap", false],
    [429, "email_relay.daily_cap", "daily_cap", false],
  ])("reads %s %s as %s (final: %s)", async (status, message, code, final) => {
    const transport = createRelayTransport(ENDPOINT, {
      fetch: () => answer(status, { type: "refused", message }),
    })
    await expect(transport.send(EMAIL)).rejects.toMatchObject({ code, final })
  })

  it("refuses a message the relay would refuse, without a request", async () => {
    let called = false
    const transport = createRelayTransport(ENDPOINT, {
      fetch: () => {
        called = true
        return answer(200, { message_id: "x" })
      },
    })
    const tooBig = { ...EMAIL, html: "x".repeat(600 * 1024) }
    await expect(transport.send(tooBig)).rejects.toMatchObject({
      code: "request_invalid",
      final: true,
    })
    expect(called).toBe(false)
  })

  it("keeps a fitting key and digests any other, the same way each time", () => {
    expect(relayKeyOf("order_placed:email:order_1")).toBe("order_placed:email:order_1")
    const odd = relayKeyOf("reset:email:cus_1:ş ç")
    expect(odd).toMatch(/^sha256:[0-9a-f]{64}$/)
    expect(relayKeyOf("reset:email:cus_1:ş ç")).toBe(odd)
  })

  it("sends an e-mail with no stream named as marketing, never as a free transactional one", () => {
    const unnamed: OutgoingEmail = { ...EMAIL }
    delete unnamed.stream
    expect(relayRequestOf(unnamed)?.stream).toBe("marketing")
    expect(relayRequestOf({ ...EMAIL, stream: "transactional" })?.stream).toBe("transactional")
  })
})

describe("choosing the relay (EMAIL_TRANSPORT=relay)", () => {
  const ENV: Record<string, string> = {
    EMAIL_TRANSPORT: "relay",
    EMAIL_FROM: "bildirim@platform.example",
    CONTROL_PLANE_PUBLIC_KEYS: rawPublicKey(cp.privateKey).toString("base64url"),
    TENANT_ID,
    TENANT_SIGNING_KEY: TEST_ONLY_TENANT_SEED.toString("base64url"),
    CONTROL_PLANE_URL: "http://cp.internal:9100",
  }
  let logged: jest.SpyInstance

  beforeEach(() => {
    logged = jest.spyOn(logger, "error").mockImplementation(() => undefined)
  })

  afterEach(() => {
    for (const name of Object.keys(ENV)) {
      Reflect.deleteProperty(process.env, name)
    }
    logged.mockRestore()
  })

  it("builds the relay transport on a managed shop", () => {
    Object.assign(process.env, ENV)
    expect(emailTransport()?.name).toBe("relay")
  })

  it("is refused at boot without the control plane's address and key", () => {
    Object.assign(process.env, ENV)
    Reflect.deleteProperty(process.env, "CONTROL_PLANE_PUBLIC_KEYS")
    Reflect.deleteProperty(process.env, "CONTROL_PLANE_URL")
    Reflect.deleteProperty(process.env, "TENANT_SIGNING_KEY")
    expect(() => emailTransport()).toThrow("relay needs CONTROL_PLANE_URL")
  })

  it("goes back to Mailpit with one setting (development is unchanged)", () => {
    Object.assign(process.env, {
      EMAIL_TRANSPORT: "mailpit",
      EMAIL_FROM: "a@b.example",
      MAILPIT_URL: "http://127.0.0.1:8025",
    })
    expect(emailTransport()?.name).toBe("mailpit")
    Reflect.deleteProperty(process.env, "MAILPIT_URL")
  })
})
