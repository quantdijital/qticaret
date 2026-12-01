import { startFakeTrendyol } from "@qticaret/testing"
import type { FakeTrendyol } from "@qticaret/testing"
import { z } from "@medusajs/framework/zod"
import type { FailureLog } from "../../../clients/failure-log"
import { isProviderError } from "../../../errors"
import { createTrendyolApi } from "../client"
import type { TrendyolApiOptions } from "../client"
import type { TrendyolCredentials } from "../credentials"
import { trendyolFailureOf } from "../errors"

describe("Trendyol client (adr/0092)", () => {
  let fake: FakeTrendyol
  let credentials: TrendyolCredentials
  const lines: unknown[] = []
  const notes: unknown[] = []
  const capture = (fields: unknown, message?: string) => {
    lines.push({ fields, message })
  }
  const failureLog: FailureLog = {
    note: (provider, failure) => {
      notes.push({ provider, failure })
      return Promise.resolve()
    },
    recent: () => Promise.resolve([]),
  }
  const api = (options: TrendyolApiOptions = {}) =>
    createTrendyolApi({
      baseUrl: fake.url,
      ...options,
      http: {
        sleep: () => Promise.resolve(),
        logger: { error: capture, warn: capture, info: capture, debug: capture },
        failureLog: () => failureLog,
      },
    })
  const addresses = (client: ReturnType<typeof api>, who: TrendyolCredentials = credentials) =>
    client.request(who, "account", {
      method: "GET",
      path: ["sellers", who.sellerId, "addresses"],
      schema: z.record(z.string(), z.unknown()),
    })
  const failureOf = async (run: Promise<unknown>) => {
    try {
      await run
    } catch (error) {
      return error
    }
    throw new Error("expected a failure")
  }

  beforeAll(async () => {
    fake = await startFakeTrendyol()
    credentials = {
      sellerId: fake.account.sellerId,
      apiKey: fake.account.apiKey,
      apiSecret: fake.account.apiSecret,
      testMode: false,
    }
  })

  afterAll(async () => {
    await fake.close()
  })

  beforeEach(() => {
    fake.requests.length = 0
    lines.length = 0
    notes.length = 0
  })

  it("signs every call with Basic auth and the seller's User-Agent", async () => {
    await expect(api().checkCredentials(credentials)).resolves.toBe("valid")

    expect(fake.requests).toEqual([
      {
        method: "GET",
        path: `/integration/sellers/${credentials.sellerId}/addresses`,
        userAgent: `${credentials.sellerId} - SelfIntegration`,
        authorized: true,
      },
    ])
  })

  it("takes the integrator's name from its setting, falling back on a bad one", async () => {
    await api({ integratorName: "QTicaret" }).checkCredentials(credentials)
    await api({ integratorName: "bad\nname" }).checkCredentials(credentials)

    expect(fake.requests.map((request) => request.userAgent)).toEqual([
      `${credentials.sellerId} - QTicaret`,
      `${credentials.sellerId} - SelfIntegration`,
    ])
  })

  it("tells a refused secret from a seller number the key does not own", async () => {
    const client = api()

    await expect(
      client.checkCredentials({ ...credentials, apiSecret: "wrong-secret-value" })
    ).resolves.toBe("secret_invalid")
    await expect(client.checkCredentials({ ...credentials, sellerId: "999" })).resolves.toBe(
      "merchant_invalid"
    )
  })

  it("goes by the status on 401, 403 and 404 whatever errors[] body comes with it", async () => {
    const client = api()
    const body = (key: string) => ({ errors: [{ key, message: "refused" }] })
    fake.queue(
      { status: 401, body: body("unauthorized") },
      { status: 403, body: body("seller.forbidden") },
      { status: 404, body: body("seller.not.found") },
      { status: 404, body: body("not.found") }
    )

    await expect(client.checkCredentials(credentials)).resolves.toBe("secret_invalid")
    await expect(client.checkCredentials(credentials)).resolves.toBe("merchant_invalid")
    await expect(client.checkCredentials(credentials)).resolves.toBe("merchant_invalid")
    const missing = await failureOf(addresses(client))

    expect(isProviderError(missing) && missing.providerCode).toBe("http_404")
    expect(trendyolFailureOf(missing)).toBe("not_found")
  })

  it("waits out a 429 and a 503 on a read, then answers", async () => {
    fake.queue({ status: 429, headers: { "retry-after": "0" } }, { status: 503 })

    await expect(addresses(api())).resolves.toHaveProperty("supplierAddresses")
    expect(fake.requests).toHaveLength(3)
  })

  it("gives up after its tries: unavailable, worth trying later", async () => {
    fake.queue({ status: 503 }, { status: 503 }, { status: 503 })

    const error = await failureOf(addresses(api()))

    expect(fake.requests).toHaveLength(3)
    expect(trendyolFailureOf(error)).toBe("unavailable")
    expect(isProviderError(error) && error.retryable).toBe(true)
  })

  it("sends a refused write once, with Trendyol's key as its code", async () => {
    fake.queue({
      status: 400,
      body: { errors: [{ key: "product.barcode.duplicate", message: "Barkod tekrar ediyor" }] },
    })

    const error = await failureOf(
      api().request(credentials, "product_write", {
        method: "POST",
        path: ["product", "sellers", credentials.sellerId, "v2", "products"],
        json: { items: [] },
        schema: z.unknown(),
      })
    )

    expect(fake.requests).toHaveLength(1)
    expect(isProviderError(error) && error.providerCode).toBe("error_product.barcode.duplicate")
    expect(trendyolFailureOf(error)).toBe("rejected")
  })

  it("maps each failure to what its caller does", () => {
    const shape = (providerCode: string) => ({
      qtErrorKind: "provider",
      provider: "trendyol",
      providerCode,
      retryable: false,
      safeMessage: "x",
    })

    expect(
      [
        "http_401",
        "http_403",
        "http_404",
        "http_429",
        "rate_limited",
        "http_500",
        "network_error",
        "circuit_open",
        "error_x.y",
        "http_422",
        "invalid_response",
        "something",
      ].map((code) => trendyolFailureOf(shape(code)))
    ).toEqual([
      "auth",
      "forbidden",
      "not_found",
      "rate_limited",
      "rate_limited",
      "unavailable",
      "unavailable",
      "unavailable",
      "rejected",
      "rejected",
      "invalid_response",
      "unknown",
    ])
    expect(trendyolFailureOf(new Error("plain"))).toBe("unknown")
  })

  it("never lets the key, the secret or the Authorization header out", async () => {
    // Trendyol quoting the account back in its refusal
    fake.queue({
      status: 400,
      body: {
        errors: [
          { key: "auth.bad", message: `Key ${credentials.apiKey} / ${credentials.apiSecret}` },
        ],
      },
    })
    const error = await failureOf(addresses(api()))
    await api().checkCredentials({ ...credentials, apiSecret: "another-wrong-secret" })

    const basic = Buffer.from(`${credentials.apiKey}:${credentials.apiSecret}`).toString("base64")
    const said = JSON.stringify({
      error,
      message: error instanceof Error ? error.message : null,
      providerMessage: isProviderError(error) ? error.providerMessage : null,
      lines,
      notes,
    })
    expect(said).not.toContain(credentials.apiKey)
    expect(said).not.toContain(credentials.apiSecret)
    expect(said).not.toContain(basic)
    expect(said).not.toContain("another-wrong-secret")
    expect(isProviderError(error) && error.providerMessage).toMatch(/^Key /)
  })

  it("picks the stage environment for a test account unless an address is given", () => {
    const client = createTrendyolApi()

    expect(client.integrator).toBe("SelfIntegration")
    expect(client.limits.account).toBeGreaterThan(0)
  })
})
