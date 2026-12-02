import { z } from "@medusajs/framework/zod"
import { createHttpClient, fetchTransport } from "../../clients"
import type { HttpClient, HttpClientOptions, HttpRequest, Transport } from "../../clients"
import { parseEnv } from "../../env"
import { registerProcessCache } from "../../cache/process-caches"
import { SELF_INTEGRATION, basicAuth, trendyolUserAgent } from "./credentials"
import type { TrendyolCredentials } from "./credentials"
import { trendyolFailureOf, trendyolFault } from "./errors"
import { sharedBucketStore } from "../rate-limit"
import { createRateLimiter } from "./rate-limit"
import type { RateLimiterOptions, TrendyolGroup } from "./rate-limit"

/**
 * Trendyol's seller API (adr/0092, docs/entegrasyonlar/pazaryeri.md §3):
 * Basic auth with the shop's key and secret, the `<sellerId> - <integrator>`
 * User-Agent on every call, a token bucket per seller and group, then the
 * shared client (`lib/clients`: timeout, backoff on 429/502/503/504 with
 * `Retry-After`, circuit breaker, failure log). The key, the secret and the
 * Authorization header are never logged: the client logs no headers, the
 * logger masks `authorization`, and Trendyol's sentences are masked of the
 * account's values (`secrets`).
 */

export const TRENDYOL_PROVIDER = "trendyol"
export const TRENDYOL_URL = "https://apigw.trendyol.com/integration"
export const TRENDYOL_STAGE_URL = "https://stageapigw.trendyol.com/integration"

export interface TrendyolApiOptions {
  /** One address for both modes (a fake server in development and tests). */
  baseUrl?: string
  /** The integrator's name in the User-Agent; `SelfIntegration` by default. */
  integratorName?: string
  rateLimit?: RateLimiterOptions
  http?: Partial<Omit<HttpClientOptions, "provider" | "baseUrl">>
}

export type TrendyolCall<T> = Omit<HttpRequest<T>, "headers" | "secrets">

export type TrendyolAccountCheck = "valid" | "merchant_invalid" | "secret_invalid"

// The statuses that say who is refused, not what: their status decides (security review O1)
const STATUS_DECIDES = new Set([401, 403, 404])
const INVOICE_PATH = /\/seller-invoice-(links|file)(\?|$)/

/**
 * A 401, 403 or 404 reaches the client without its body: an `errors[]`
 * body there (`jsonFault`) would otherwise turn it into `error_<key>`, and a
 * refused key or a seller number the key does not own would read as a
 * refused request (`rejected`) instead of `secret_invalid`/`merchant_invalid`.
 */
export function statusFirst(transport: Transport): Transport {
  return async (request) => {
    const response = await transport(request)
    // An invoice Trendyol already holds is 409: sent, whatever its body says (T-P7b)
    const held = response.status === 409 && INVOICE_PATH.test(request.url)
    return STATUS_DECIDES.has(response.status) || held ? { ...response, text: "" } : response
  }
}

// The seller's addresses: a read any working account may make, nothing changed
const addressesSchema = z.record(z.string(), z.unknown())

export function createTrendyolApi(options: TrendyolApiOptions = {}) {
  const integrator = options.integratorName ?? SELF_INTEGRATION
  const limiter = createRateLimiter(options.rateLimit)
  const clients = new Map<string, HttpClient>()

  const clientFor = (testMode: boolean): HttpClient => {
    const baseUrl = options.baseUrl ?? (testMode ? TRENDYOL_STAGE_URL : TRENDYOL_URL)
    let client = clients.get(baseUrl)
    if (!client) {
      client = createHttpClient({
        timeoutMs: 15_000,
        ...options.http,
        baseUrl,
        provider: TRENDYOL_PROVIDER,
        transport: statusFirst(options.http?.transport ?? fetchTransport),
        jsonFault: trendyolFault,
      })
      clients.set(baseUrl, client)
    }
    return client
  }

  /** One call in the seller's name, after a token of its group. */
  async function request<T>(
    credentials: TrendyolCredentials,
    group: TrendyolGroup,
    call: TrendyolCall<T>
  ): Promise<T> {
    await limiter.take(credentials.sellerId, group, call.signal)
    return clientFor(credentials.testMode).request({
      ...call,
      headers: {
        authorization: basicAuth(credentials),
        "user-agent": trendyolUserAgent(credentials.sellerId, integrator),
        accept: "application/json",
      },
      secrets: [credentials.apiKey, credentials.apiSecret],
      // A group's 5xx opens its breaker alone: failing product writes never stop order reads
      breakerGroup: group,
    })
  }

  /**
   * The health call: the seller's addresses. 401 is the key or secret;
   * 403 or 404 a seller number the key does not own (to be confirmed on a
   * real account, F16). Anything else is thrown for the caller.
   */
  async function checkCredentials(
    credentials: TrendyolCredentials,
    callOptions: { signal?: AbortSignal } = {}
  ): Promise<TrendyolAccountCheck> {
    try {
      await request(credentials, "account", {
        method: "GET",
        path: ["sellers", credentials.sellerId, "addresses"],
        schema: addressesSchema,
        ...(callOptions.signal ? { signal: callOptions.signal } : {}),
      })
      return "valid"
    } catch (error) {
      const failure = trendyolFailureOf(error)
      if (failure === "auth") {
        return "secret_invalid"
      }
      if (failure === "forbidden" || failure === "not_found") {
        return "merchant_invalid"
      }
      throw error
    }
  }

  return { request, checkCredentials, limits: limiter.limits, integrator }
}

export type TrendyolApi = ReturnType<typeof createTrendyolApi>

let shared: { key: string; api: TrendyolApi } | undefined
// A new client (circuit breaker, buckets) per spec file of a bundled test run
registerProcessCache(() => {
  shared = undefined
})

/** One client per address and integrator; a local fake server's in development (`TRENDYOL_BASE_URL`). */
export function trendyolApi(): TrendyolApi {
  const env = parseEnv()
  const fake = env.TRENDYOL_BASE_URL
  const integratorName = env.TRENDYOL_INTEGRATOR_NAME ?? SELF_INTEGRATION
  const key = `${fake ?? "live"}|${integratorName}`
  if (shared?.key !== key) {
    shared = {
      key,
      api: createTrendyolApi({
        integratorName,
        // One bucket for the server and the worker (adr/0092 §8)
        rateLimit: { store: sharedBucketStore() },
        ...(fake ? { baseUrl: fake } : {}),
      }),
    }
  }
  return shared.api
}
