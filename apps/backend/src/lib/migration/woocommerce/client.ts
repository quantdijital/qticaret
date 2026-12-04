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
import { translate, wooCommerceError } from "./errors"
import { CALL_HEADER, observedTransport } from "./observed"
import type { Observed } from "./observed"

export { wooCommerceError } from "./errors"
export type { WooCommerceErrorCode } from "./errors"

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
 * A hostile site cannot hold a run: it has a time budget, a budget of
 * time spent waiting and a budget of bytes, each ending it with its own
 * key (a later run resumes). Errors carry i18n keys (`errors.ts`).
 */

export const WOOCOMMERCE_PER_PAGE = 100
export const WOOCOMMERCE_TIMEOUT_MS = 30_000
export const WOOCOMMERCE_MAX_PAGE_BYTES = 10 * 1024 * 1024
/** What a panel check reads per call: a currency, one id, the site's name. */
export const WOOCOMMERCE_CHECK_BYTES = 64 * 1024
export const WOOCOMMERCE_PARALLEL = 2
/** A run reads this many pages of one list at most (a million records). */
export const WOOCOMMERCE_MAX_PAGES = 10_000
/** How long one run (one pace) may read the site before it stops; a later run resumes. */
export const WOOCOMMERCE_RUN_BUDGET_MS = 6 * 60 * 60 * 1000
/** How long one client may spend waiting out refusals in all. */
export const WOOCOMMERCE_MAX_TOTAL_WAIT_MS = 30 * 60 * 1000
/** How much one client may read in all. */
export const WOOCOMMERCE_MAX_RUN_BYTES = 2 * 1024 * 1024 * 1024
// A site asking for a longer wait than this is given up rather than waited for
const MAX_WAIT_MS = 5 * 60_000
// Without a Retry-After: one second, doubled each refusal, to half a minute
const backoff = (refusals: number) => Math.min(1_000 * 2 ** refusals, 30_000)

const API = ["wp-json", "wc", "v3"] as const
const SEGMENT = /^[A-Za-z0-9_-]{1,64}$/
// Names that would carry the key in the address (WooCommerce reads them over https)
const RESERVED_QUERY = /^(consumer_key|consumer_secret|oauth_.*)$/i

export interface WooCommerceApiOptions {
  /**
   * Tests: a fake WooCommerce's origin, reached as given; null for the site
   * itself. Unset: `WOOCOMMERCE_BASE_URL` on a developer's machine, else the site.
   */
  origin?: string | null
  /** Tests: the transport; `safeTransport` for the owner's site, fetch for a fake's. */
  transport?: Transport
  /** A run's pace, shared with its other reads (its own time budget); two at once by default. */
  pace?: FetchPace
  /** The run's time budget when the client makes its pace (`WOOCOMMERCE_RUN_BUDGET_MS`). */
  budgetMs?: number
  /** Time spent waiting out refusals, in all (`WOOCOMMERCE_MAX_TOTAL_WAIT_MS`). */
  maxWaitMs?: number
  /** Bytes read, in all (`WOOCOMMERCE_MAX_RUN_BYTES`). */
  maxBytes?: number
  /** Tests: one call's timeout (`WOOCOMMERCE_TIMEOUT_MS`). */
  timeoutMs?: number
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
  /** A smaller answer than a page's 10 MB (`WOOCOMMERCE_CHECK_BYTES` for the panel's check). */
  maxBytes?: number
}

export interface WooCommercePage<T> {
  /** 1-based. */
  page: number
  items: T[]
  /** `X-WP-Total` and `X-WP-TotalPages`; null when the site leaves them out. */
  total: number | null
  totalPages: number | null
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
    timeoutMs: options.timeoutMs ?? WOOCOMMERCE_TIMEOUT_MS,
    maxResponseBytes: WOOCOMMERCE_MAX_PAGE_BYTES,
    // Refusals are waited out below, at the run's pace, not by the client
    retry: { attempts: 1 },
    ...(options.sleep ? { sleep: options.sleep } : {}),
    ...(options.now ? { now: options.now } : {}),
    ...(options.logger ? { logger: options.logger } : {}),
    ...(options.failureLog ? { failureLog: options.failureLog } : {}),
  })
  const pace =
    options.pace ??
    new FetchPace(
      WOOCOMMERCE_PARALLEL,
      options.now,
      options.sleep,
      options.budgetMs ?? WOOCOMMERCE_RUN_BUDGET_MS
    )
  const patient = options.patient ?? true
  const maxWaitMs = options.maxWaitMs ?? WOOCOMMERCE_MAX_TOTAL_WAIT_MS
  const maxBytes = options.maxBytes ?? WOOCOMMERCE_MAX_RUN_BYTES
  let waited = 0
  let read = 0

  /** One GET, refusals waited out within the budgets; the answer and its paging headers. */
  async function call<T>(
    path: string | readonly string[],
    logPath: string,
    schema: z.ZodType<T>,
    { query, signal, maxBytes: answerBytes }: WooCommerceReadOptions
  ): Promise<{ data: T; seen: Observed | undefined }> {
    for (const name of Object.keys(query ?? {})) {
      if (RESERVED_QUERY.test(name)) {
        throw new Error(`woocommerce client: the query cannot name ${name}`)
      }
    }
    for (let refusals = 0; ; refusals++) {
      if (pace.expired()) {
        throw wooCommerceError("woocommerce.run_budget_spent", true)
      }
      const id = observed.tag()
      let data: T
      let seen: Observed | undefined
      try {
        data = await pace.run(() =>
          http.request({
            path,
            ...(query ? { query } : {}),
            headers: { [CALL_HEADER]: id },
            logPath,
            secrets,
            ...(answerBytes === undefined ? {} : { maxResponseBytes: answerBytes }),
            ...(signal ? { signal } : {}),
            schema,
          })
        )
        seen = observed.take(id)
      } catch (error) {
        const failed = observed.take(id)
        if (!(error instanceof ProviderError) || !error.retryable || !patient || signal?.aborted) {
          throw translate(error, failed)
        }
        const wait = error.retryAfterMs ?? backoff(refusals)
        if (wait > MAX_WAIT_MS) {
          throw wooCommerceError("woocommerce.site_busy", true)
        }
        waited += wait
        if (waited > maxWaitMs) {
          throw wooCommerceError("woocommerce.wait_budget_spent", true)
        }
        pace.refused(wait, host, error.providerCode)
        if (pace.trippedBy(host) !== null || refusals + 1 >= HOST_TRIP) {
          throw wooCommerceError("woocommerce.site_busy", true)
        }
        continue
      }
      pace.succeeded(host)
      read += seen?.bytes ?? 0
      if (read > maxBytes) {
        throw wooCommerceError("woocommerce.byte_budget_spent", true)
      }
      return { data, seen }
    }
  }

  /** One record or document under `/wp-json/wc/v3/<resource>`. */
  async function get<T>(
    resource: readonly string[],
    schema: z.ZodType<T>,
    options: WooCommerceReadOptions = {}
  ): Promise<{ data: T; total: number | null; totalPages: number | null }> {
    const path = resourcePath(resource)
    const { data, seen } = await call(path, logPathOf(path), schema, options)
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
    { from = 1, ...options }: WooCommerceReadOptions & { from?: number } = {}
  ): AsyncGenerator<WooCommercePage<T>> {
    const path = resourcePath(resource)
    const list = z.array(item).max(WOOCOMMERCE_PER_PAGE)
    for (let page = Math.max(1, Math.floor(from)); ; page++) {
      if (page > WOOCOMMERCE_MAX_PAGES) {
        throw wooCommerceError("woocommerce.too_many_pages")
      }
      const query = { ...options.query, page, per_page: WOOCOMMERCE_PER_PAGE }
      const { data, seen } = await call(path, logPathOf(path), list, { ...options, query })
      const totalPages = seen?.totalPages ?? null
      yield { page, items: data, total: seen?.total ?? null, totalPages }
      if (data.length < WOOCOMMERCE_PER_PAGE || (totalPages !== null && page >= totalPages)) {
        return
      }
    }
  }

  /** The WordPress REST index (`/wp-json/`): the site's name and its API namespaces. */
  async function index<T>(schema: z.ZodType<T>, options: WooCommerceReadOptions = {}): Promise<T> {
    return (await call("/wp-json/", "/wp-json/", schema, options)).data
  }

  return { get, pages, index }
}

export type WooCommerceApi = ReturnType<typeof createWooCommerceApi>
