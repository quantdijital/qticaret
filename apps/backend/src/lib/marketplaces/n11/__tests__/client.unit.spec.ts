import { startFakeN11 } from "@qticaret/testing"
import type { FakeN11 } from "@qticaret/testing"
import type { FailureLog } from "../../../clients/failure-log"
import { issueCodeOf } from "../../issues"
import { createAdapter } from "../../registry"
import { N11_CAPABILITIES, createN11Adapter } from "../adapter"
import { createN11Api } from "../client"
import type { N11ApiOptions } from "../client"
import { N11_AUTH_HEADERS, n11AccountRef, n11CredentialsOf } from "../credentials"
import type { N11Credentials } from "../credentials"

describe("N11 client and adapter (S1, read half)", () => {
  let fake: FakeN11
  let credentials: N11Credentials
  const lines: unknown[] = []
  const capture = (fields: unknown, message?: string) => {
    lines.push({ fields, message })
  }
  const failureLog: FailureLog = {
    note: () => Promise.resolve(),
    recent: () => Promise.resolve([]),
  }
  const api = (options: N11ApiOptions = {}) =>
    createN11Api({
      baseUrl: fake.url,
      ...options,
      http: {
        sleep: () => Promise.resolve(),
        logger: { error: capture, warn: capture, info: capture, debug: capture },
        failureLog: () => failureLog,
      },
    })

  beforeAll(async () => {
    fake = await startFakeN11()
    credentials = { appKey: fake.account.appKey, appSecret: fake.account.appSecret }
  })
  afterAll(() => fake.close())
  beforeEach(() => {
    fake.requests.length = 0
    lines.length = 0
  })

  it("reads the account from the stored secrets; a missing one is no account", () => {
    expect(n11CredentialsOf({ settings: {}, secrets: { app_key: "k", app_secret: "s" } })).toEqual({
      appKey: "k",
      appSecret: "s",
    })
    expect(n11CredentialsOf({ settings: {}, secrets: { app_key: "k" } })).toBeNull()
    expect(n11CredentialsOf(null)).toBeNull()
  })

  it("names the account in the rate buckets by a hash, never the key", () => {
    const ref = n11AccountRef(credentials)
    expect(ref).toMatch(/^[0-9a-f]{16}$/)
    expect(ref).not.toContain(credentials.appKey.slice(0, 8))
  })

  it("sends the key and secret in headers and checks the account on the order list", async () => {
    expect(await api().checkCredentials(credentials)).toBe("valid")
    expect(fake.requests).toEqual([
      expect.objectContaining({
        path: "/rest/delivery/v1/shipmentPackages",
        query: expect.objectContaining({ page: "0", size: "1" }) as unknown,
        authorized: true,
      }),
    ])
  })

  it("answers secret_invalid for a refused key or secret (401 or 403)", async () => {
    expect(await api().checkCredentials({ ...credentials, appSecret: "wrong-secret" })).toBe(
      "secret_invalid"
    )
    fake.queue({ status: 403, body: { message: "forbidden" } })
    expect(await api().checkCredentials(credentials)).toBe("secret_invalid")
  })

  it("throws what says nothing about the account, after its retries", async () => {
    fake.queue({ status: 503 }, { status: 503 }, { status: 503 }, { status: 503 })
    const caught = await api()
      .checkCredentials(credentials)
      .catch((error: unknown) => error)
    expect(issueCodeOf(caught)).toBe("unavailable")
  })

  it("takes other header names as configured (the real spelling is unconfirmed)", async () => {
    const other = await startFakeN11(undefined, {
      authHeaders: { key: "app-key", secret: "app-secret" },
    })
    try {
      const own = { appKey: other.account.appKey, appSecret: other.account.appSecret }
      const defaults = createN11Api({
        baseUrl: other.url,
        http: { sleep: () => Promise.resolve() },
      })
      expect(await defaults.checkCredentials(own)).toBe("secret_invalid")
      const configured = createN11Api({
        baseUrl: other.url,
        authHeaders: { key: "app-key", secret: "app-secret" },
      })
      expect(await configured.checkCredentials(own)).toBe("valid")
    } finally {
      await other.close()
    }
    expect(N11_AUTH_HEADERS).toEqual({ key: "appkey", secret: "appsecret" })
  })

  it("never logs the key or the secret", async () => {
    fake.queue({ status: 400, body: { message: `bad ${credentials.appSecret}` } })
    await api()
      .checkCredentials(credentials)
      .catch(() => undefined)
    const logged = JSON.stringify(lines)
    expect(logged).not.toContain(credentials.appKey)
    expect(logged).not.toContain(credentials.appSecret)
  })

  it("is the registry's n11 adapter, refused without an account", () => {
    const account = {
      channel: "n11" as const,
      market: "default",
      settings: {},
      secrets: { app_key: credentials.appKey, app_secret: credentials.appSecret },
    }
    expect(createAdapter(account).key).toBe("n11")
    expect(() => createN11Adapter({ ...account, secrets: {} }, api())).toThrow(
      "marketplaces.n11_not_connected"
    )
  })

  it("declares what developer.n11.com documents: no webhook, sandbox, label or own carrier", () => {
    const adapter = createN11Adapter(
      {
        channel: "n11",
        market: "default",
        settings: {},
        secrets: { app_key: "k", app_secret: "s" },
      },
      api()
    )
    expect(adapter.capabilities({ market: "default" })).toEqual(N11_CAPABILITIES)
    expect(N11_CAPABILITIES).toMatchObject({
      listingKey: "stock_code",
      brands: "free_text",
      orderWebhook: "none",
      sandbox: false,
      marketplaceLabel: false,
      ownCarrier: "none",
      invoice: "none",
      claims: "none",
      questions: false,
    })
    expect("searchBrands" in adapter).toBe(false)
    expect("setTracking" in adapter).toBe(false)
  })
})
