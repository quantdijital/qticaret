import { createHttpClient, fetchTransport } from "../../clients"
import type { HttpClient, HttpClientOptions, HttpRequest, Transport } from "../../clients"
import { registerProcessCache } from "../../cache/process-caches"
import { parseEnv } from "../../env"
import { isProviderError } from "../../errors"
import { createChannelLimiter, sharedBucketStore } from "../rate-limit"
import type { RateLimiterOptions } from "../rate-limit"
import { N11_AUTH_HEADERS, n11AccountRef } from "./credentials"
import type { N11Credentials } from "./credentials"
import { packagesPageSchema } from "./orders"

/**
 * N11's seller REST API (developer.n11.com; docs/entegrasyonlar/
 * pazaryeri-standardi.md §1): the key and secret in headers on every call,
 * a token bucket per account and group (the shared Redis bucket), then the
 * shared client (timeout, backoff on 429/5xx, a breaker per group, failure
 * log). The key and secret are never logged: the client logs no headers and
 * masks the account's values (`secrets`) out of N11's sentences.
 *
 * REST only. What N11 still serves over SOAP alone (invoice link, claims,
 * questions, catalogue search) is not here: the adapter declares it
 * unsupported until a SOAP client is written.
 */

export const N11_PROVIDER = "n11"
export const N11_URL = "https://api.n11.com"

export type N11Group =
  "orders" | "catalog" | "account" | "products" | "stock_price" | "package_write"

/** Calls a minute, per account. */
export const DEFAULT_N11_LIMITS: Readonly<Record<N11Group, number>> = Object.freeze({
  // The order list's documented limit is 1000 a minute; kept well under it
  orders: 300,
  // No published limit for the category reads; read weekly, kept low
  catalog: 30,
  account: 30,
  // The product tasks, the product query and the price-stock task: no published limit (F16);
  // a task carries up to 1000 SKUs, so few calls are needed
  products: 60,
  stock_price: 60,
  // The order line status update (Picking): no published limit (F16)
  package_write: 120,
})

export interface N11ApiOptions {
  /** A fake server in development and tests; N11 has no test environment. */
  baseUrl?: string
  /** The headers' names; see `N11_AUTH_HEADERS` (to be confirmed, F16). */
  authHeaders?: { key: string; secret: string }
  rateLimit?: RateLimiterOptions<N11Group>
  http?: Partial<Omit<HttpClientOptions, "provider" | "baseUrl">>
}

export type N11Call<T> = Omit<HttpRequest<T>, "headers" | "secrets">

export type N11AccountCheck = "valid" | "secret_invalid"

const STATUS_DECIDES = new Set([401, 403, 404])

/** A 401, 403 or 404 is judged by its status alone, never by a body that names another cause. */
const statusFirst =
  (transport: Transport): Transport =>
  async (request) => {
    const response = await transport(request)
    return STATUS_DECIDES.has(response.status) ? { ...response, text: "" } : response
  }

export function createN11Api(options: N11ApiOptions = {}) {
  const headers = options.authHeaders ?? N11_AUTH_HEADERS
  const limiter = createChannelLimiter("n11", DEFAULT_N11_LIMITS, options.rateLimit)
  const client: HttpClient = createHttpClient({
    timeoutMs: 15_000,
    ...options.http,
    baseUrl: options.baseUrl ?? N11_URL,
    provider: N11_PROVIDER,
    transport: statusFirst(options.http?.transport ?? fetchTransport),
  })

  /** One call with the account's key, after a token of its group. */
  async function request<T>(
    credentials: N11Credentials,
    group: N11Group,
    call: N11Call<T>
  ): Promise<T> {
    await limiter.take(n11AccountRef(credentials), group, call.signal)
    return client.request({
      ...call,
      headers: {
        [headers.key]: credentials.appKey,
        [headers.secret]: credentials.appSecret,
        accept: "application/json",
      },
      secrets: [credentials.appKey, credentials.appSecret],
      breakerGroup: group,
    })
  }

  /**
   * The health call: one package of the order list, nothing changed (N11
   * has no account endpoint). 401 or 403 is the key or secret; N11 has no
   * seller number, so there is no `merchant_invalid`. Anything else is
   * thrown for the caller.
   */
  async function checkCredentials(
    credentials: N11Credentials,
    callOptions: { signal?: AbortSignal } = {}
  ): Promise<N11AccountCheck> {
    try {
      await request(credentials, "account", {
        method: "GET",
        path: ["rest", "delivery", "v1", "shipmentPackages"],
        query: { page: 0, size: 1 },
        schema: packagesPageSchema,
        ...(callOptions.signal ? { signal: callOptions.signal } : {}),
      })
      return "valid"
    } catch (error) {
      if (
        isProviderError(error) &&
        (error.providerCode === "http_401" || error.providerCode === "http_403")
      ) {
        return "secret_invalid"
      }
      throw error
    }
  }

  return { request, checkCredentials, limits: limiter.limits }
}

export type N11Api = ReturnType<typeof createN11Api>

let shared: { key: string; api: N11Api } | undefined
registerProcessCache(() => {
  shared = undefined
})

/** One client per address; a local fake server's in development (`N11_BASE_URL`). */
export function n11Api(): N11Api {
  const fake = parseEnv().N11_BASE_URL
  const key = fake ?? "live"
  if (shared?.key !== key) {
    shared = {
      key,
      api: createN11Api({
        rateLimit: { store: sharedBucketStore() },
        ...(fake ? { baseUrl: fake } : {}),
      }),
    }
  }
  return shared.api
}
