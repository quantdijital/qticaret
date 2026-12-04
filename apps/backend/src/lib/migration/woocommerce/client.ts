import { z } from "@medusajs/framework/zod"
import { createHttpClient, fetchTransport, safeTransport } from "../../clients"
import type { FailureLog } from "../../clients/failure-log"
import type { QueryValues } from "../../clients/request"
import type { Transport } from "../../clients/transport"
import { ProviderError } from "../../errors"
import type { StructuredLogger } from "../../logging"
import { FetchPace, HOST_TRIP } from "../fetch-pace"
import {
  CONSUMER_KEY,
  CONSUMER_SECRET,
  WOOCOMMERCE_PROVIDER,
  wooCommerceFakeOrigin,
  wooCommerceSiteUrl,
} from "./credentials"
import type { WooCommerceCredentials } from "./credentials"
import { CALL_HEADER, observedTransport } from "./observed"
import type { Observed } from "./observed"

/**
 * WooCommerce's REST API v3 (`/wp-json/wc/v3`), read to move a shop here
 * (adr/0042; woocommerce.github.io/woocommerce-rest-api-docs). Only GETs.
 *
 * The address is the owner's, so every call goes through `safeTransport`:
 * public addresses only, the DNS answer pinned, no redirect followed (the
 * key would cross it): a site that redirects is told to use the address
 * it redirects to. The key travels as Basic auth over https, never in the
 * query string. Lists are read a hundred at a time, two calls at once
 * (`FetchPace`); a site that turns calls away is waited out (its
 * `Retry-After` kept) and given up after `HOST_TRIP` refusals in a row.
 * Errors carry i18n keys (`woocommerce.*`), never the site's own words.
 */

export const WOOCOMMERCE_PER_PAGE = 100
export const WOOCOMMERCE_TIMEOUT_MS = 30_000
export const WOOCOMMERCE_MAX_PAGE_BYTES = 10 * 1024 * 1024
export const WOOCOMMERCE_PARALLEL = 2
/** A run reads this many pages of one list at most (a million records). */
export const WOOCOMMERCE_MAX_PAGES = 10_000
// A site asking for a longer wait than this is given up rather than waited for
const MAX_WAIT_MS = 5 * 60_000
// Without a Retry-After: one second, doubled each refusal, to half a minute
const backoff = (refusals: number) => Math.min(1_000 * 2 ** refusals, 30_000)
// A run takes as long as the site needs; HOST_TRIP and MAX_WAIT_MS bound a stubborn one
const PACE_BUDGET_MS = 7 * 24 * 60 * 60 * 1000

const API = ["wp-json", "wc", "v3"] as const
const SEGMENT = /^[A-Za-z0-9_-]{1,64}$/
// Names that would carry the key in the address (WooCommerce reads them over https)
const RESERVED_QUERY = /^(consumer_key|consumer_secret|oauth_.*)$/i
const REDIRECTS = new Set(["redirect_not_allowed", "too_many_redirects"])

export type WooCommerceErrorCode =
  | "woocommerce.site_url_invalid"
  | "woocommerce.site_redirects"
  | "woocommerce.address_refused"
  | "woocommerce.key_refused"
  | "woocommerce.key_cannot_read"
  | "woocommerce.not_found"
  | "woocommerce.request_refused"
  | "woocommerce.page_too_large"
  | "woocommerce.invalid_response"
  | "woocommerce.too_many_pages"
  | "woocommerce.site_busy"
  | "woocommerce.unreachable"

export interface WooCommerceApiOptions {
  /**
   * Tests: a fake WooCommerce's origin, reached as given; null for the site
   * itself. Unset: `WOOCOMMERCE_BASE_URL` on a developer's machine, else the site.
   */
  origin?: string | null
  /** Tests: the transport; `safeTransport` for the owner's site, fetch for a fake's. */
  transport?: Transport
  /** A run's pace, shared with its other reads; two at once by default. */
  pace?: FetchPace
  /** Whether refusals (429, 503, a lost connection) are waited out; false: thrown at once. */
  patient?: boolean
  sleep?: (ms: number) => Promise<void>
  now?: () => number
  logger?: StructuredLogger
  failureLog?: () => FailureLog
}

export interface WooCommerceReadOptions {
  query?: QueryValues
  signal?: AbortSignal
}

export interface WooCommercePage<T> {
  /** 1-based. */
  page: number
  items: T[]
  /** `X-WP-Total` and `X-WP-TotalPages`; null when the site leaves them out. */
  total: number | null
  totalPages: number | null
}

export const wooCommerceError = (code: WooCommerceErrorCode, retryable = false): ProviderError =>
  new ProviderError({ provider: WOOCOMMERCE_PROVIDER, providerCode: code, retryable })

/** The shared client's failure as WooCommerce's own key; never its cause or its text. */
function translate(error: unknown, seen: Observed | undefined): unknown {
  if (!(error instanceof ProviderError) || error.provider !== WOOCOMMERCE_PROVIDER) {
    return error
  }
  const code = error.providerCode
  if (code === "url_not_allowed") {
    return wooCommerceError(
      seen?.refusal && REDIRECTS.has(seen.refusal)
        ? "woocommerce.site_redirects"
        : "woocommerce.address_refused"
    )
  }
  if (code === "aborted" || code.startsWith("woocommerce.")) {
    return error
  }
  const status = /^http_(\d{3})$/.exec(code)?.[1]
  const known: Record<string, WooCommerceErrorCode> = {
    "401": "woocommerce.key_refused",
    "403": "woocommerce.key_cannot_read",
    "404": "woocommerce.not_found",
    "410": "woocommerce.not_found",
    response_too_large: "woocommerce.page_too_large",
    invalid_response: "woocommerce.invalid_response",
  }
  const mapped = known[status ?? code]
  if (mapped) {
    return wooCommerceError(mapped)
  }
  if (status?.startsWith("3")) {
    return wooCommerceError("woocommerce.site_redirects")
  }
  if (status?.startsWith("4") && status !== "429") {
    return wooCommerceError("woocommerce.request_refused")
  }
  return wooCommerceError("woocommerce.unreachable", true)
}

const resourcePath = (resource: readonly string[]): string[] => {
  if (resource.length === 0 || !resource.every((segment) => SEGMENT.test(segment))) {
    throw new Error("woocommerce client: a resource is plain segments")
  }
  return [...API, ...resource]
}

// Fixed words and `:id`: a record's number is no part of a log line
const logPathOf = (path: readonly string[]): string =>
  `/${path.map((segment) => (/^\d+$/.test(segment) ? ":id" : segment)).join("/")}`

export function createWooCommerceApi(
  credentials: WooCommerceCredentials,
  options: WooCommerceApiOptions = {}
) {
  const fake =
    options.origin === undefined ? wooCommerceFakeOrigin() : (options.origin ?? undefined)
  if (fake === undefined && wooCommerceSiteUrl(credentials.siteUrl) !== credentials.siteUrl) {
    throw wooCommerceError("woocommerce.site_url_invalid")
  }
  if (
    !CONSUMER_KEY.test(credentials.consumerKey) ||
    !CONSUMER_SECRET.test(credentials.consumerSecret)
  ) {
    throw wooCommerceError("woocommerce.key_refused")
  }
  const baseUrl = fake ?? credentials.siteUrl
  const host = new URL(baseUrl).host
  const observed = observedTransport(
    options.transport ?? (fake === undefined ? safeTransport : fetchTransport)
  )
  const basic = Buffer.from(`${credentials.consumerKey}:${credentials.consumerSecret}`).toString(
    "base64"
  )
  const secrets = [credentials.consumerKey, credentials.consumerSecret, basic]
  const http = createHttpClient({
    provider: WOOCOMMERCE_PROVIDER,
    baseUrl,
    transport: observed.transport,
    defaultHeaders: { authorization: `Basic ${basic}` },
    timeoutMs: WOOCOMMERCE_TIMEOUT_MS,
    maxResponseBytes: WOOCOMMERCE_MAX_PAGE_BYTES,
    // Refusals are waited out below, at the run's pace, not by the client
    retry: { attempts: 1 },
    ...(options.sleep ? { sleep: options.sleep } : {}),
    ...(options.now ? { now: options.now } : {}),
    ...(options.logger ? { logger: options.logger } : {}),
    ...(options.failureLog ? { failureLog: options.failureLog } : {}),
  })
  const pace =
    options.pace ?? new FetchPace(WOOCOMMERCE_PARALLEL, options.now, options.sleep, PACE_BUDGET_MS)
  const patient = options.patient ?? true

  /** One GET, refusals waited out; the answer and its paging headers. */
  async function call<T>(
    path: string | readonly string[],
    logPath: string,
    schema: z.ZodType<T>,
    { query, signal }: WooCommerceReadOptions
  ): Promise<{ data: T; seen: Observed | undefined }> {
    for (const name of Object.keys(query ?? {})) {
      if (RESERVED_QUERY.test(name)) {
        throw new Error(`woocommerce client: the query cannot name ${name}`)
      }
    }
    for (let refusals = 0; ; refusals++) {
      const id = observed.tag()
      try {
        const data = await pace.run(() =>
          http.request({
            path,
            ...(query ? { query } : {}),
            headers: { [CALL_HEADER]: id },
            logPath,
            secrets,
            ...(signal ? { signal } : {}),
            schema,
          })
        )
        pace.succeeded(host)
        return { data, seen: observed.take(id) }
      } catch (error) {
        const seen = observed.take(id)
        if (!(error instanceof ProviderError) || !error.retryable || !patient || signal?.aborted) {
          throw translate(error, seen)
        }
        const wait = error.retryAfterMs ?? backoff(refusals)
        if (wait > MAX_WAIT_MS) {
          throw wooCommerceError("woocommerce.site_busy", true)
        }
        pace.refused(wait, host, error.providerCode)
        if (pace.trippedBy(host) !== null || refusals + 1 >= HOST_TRIP) {
          throw wooCommerceError("woocommerce.site_busy", true)
        }
      }
    }
  }

  /** One record or document under `/wp-json/wc/v3/<resource>`. */
  async function get<T>(
    resource: readonly string[],
    schema: z.ZodType<T>,
    read: WooCommerceReadOptions = {}
  ): Promise<{ data: T; total: number | null; totalPages: number | null }> {
    const path = resourcePath(resource)
    const { data, seen } = await call(path, logPathOf(path), schema, read)
    return { data, total: seen?.total ?? null, totalPages: seen?.totalPages ?? null }
  }

  /**
   * A list, a page at a time from `from` (a resumed run): a hundred
   * records each, until a short page or the last the site counts. `item`
   * checks every record; `z.unknown()` leaves that to the caller.
   */
  async function* pages<T>(
    resource: readonly string[],
    item: z.ZodType<T>,
    { from = 1, ...read }: WooCommerceReadOptions & { from?: number } = {}
  ): AsyncGenerator<WooCommercePage<T>> {
    const path = resourcePath(resource)
    const list = z.array(item).max(WOOCOMMERCE_PER_PAGE)
    for (let page = Math.max(1, Math.floor(from)); ; page++) {
      if (page > WOOCOMMERCE_MAX_PAGES) {
        throw wooCommerceError("woocommerce.too_many_pages")
      }
      const query = { ...read.query, page, per_page: WOOCOMMERCE_PER_PAGE }
      const { data, seen } = await call(path, logPathOf(path), list, { ...read, query })
      const totalPages = seen?.totalPages ?? null
      yield { page, items: data, total: seen?.total ?? null, totalPages }
      if (data.length < WOOCOMMERCE_PER_PAGE || (totalPages !== null && page >= totalPages)) {
        return
      }
    }
  }

  /** The WordPress REST index (`/wp-json/`): the site's name and its API namespaces. */
  async function index<T>(schema: z.ZodType<T>, read: WooCommerceReadOptions = {}): Promise<T> {
    return (await call("/wp-json/", "/wp-json/", schema, read)).data
  }

  return { get, pages, index }
}

export type WooCommerceApi = ReturnType<typeof createWooCommerceApi>
