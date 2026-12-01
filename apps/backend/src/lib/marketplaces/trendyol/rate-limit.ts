import { ProviderError } from "../../errors"

/**
 * Trendyol's rate limits are per group and per seller, a minute's count that
 * grows with the seller's tier (docs/entegrasyonlar/pazaryeri.md §3, §7). A
 * token bucket per seller and group: a call takes a token or waits for one;
 * a wait longer than `maxWaitMs` is not made, the call fails `rate_limited`
 * (retryable) for the job to try again later. The defaults are the lowest
 * tier; a client may raise them for a bigger seller.
 *
 * One bucket per process: the server and the worker each keep their own.
 * The sync jobs (P4) run in the worker alone; a shared Redis bucket is their
 * PR's choice if two processes ever call one group.
 */

export type TrendyolGroup =
  "product_write" | "stock_price" | "orders" | "claims_action" | "catalog" | "account"

/** Calls a minute, per seller. */
export const DEFAULT_TRENDYOL_LIMITS: Readonly<Record<TrendyolGroup, number>> = Object.freeze({
  product_write: 200,
  stock_price: 350,
  orders: 30,
  claims_action: 5,
  // Category trees, attributes, brands: no published group; kept low, read weekly
  catalog: 30,
  // The health and account reads
  account: 30,
})

export interface RateLimiterOptions {
  limits?: Partial<Record<TrendyolGroup, number>>
  /** The longest a call waits for a token; longer fails `rate_limited`. */
  maxWaitMs?: number
  now?: () => number
  /** Waits `ms`; rejects as soon as `signal` aborts (security review D1). */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
}

interface Bucket {
  tokens: number
  at: number
}

const MINUTE_MS = 60_000

const aborted = () =>
  new ProviderError({ provider: "trendyol", providerCode: "aborted", retryable: false })

/** A timer that an abort clears at once, so a cancelled call does not sit out its wait. */
export const abortableWait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(aborted())
      return
    }
    const onAbort = () => {
      clearTimeout(timer)
      reject(aborted())
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort)
      resolve()
    }, ms)
    signal?.addEventListener("abort", onAbort, { once: true })
  })

export function createRateLimiter(options: RateLimiterOptions = {}) {
  const limits = { ...DEFAULT_TRENDYOL_LIMITS, ...options.limits }
  for (const [group, perMinute] of Object.entries(limits)) {
    if (!Number.isInteger(perMinute) || perMinute < 1) {
      throw new Error(`trendyol rate limit: ${group} must be a positive integer`)
    }
  }
  const maxWaitMs = options.maxWaitMs ?? 15_000
  const now = options.now ?? Date.now
  const sleep = options.sleep ?? abortableWait
  const buckets = new Map<string, Bucket>()

  /** Refills the bucket for the time passed; the tokens it holds now. */
  function refill(key: string, perMinute: number): Bucket {
    const at = now()
    const bucket = buckets.get(key) ?? { tokens: perMinute, at }
    const earned = ((at - bucket.at) * perMinute) / MINUTE_MS
    bucket.tokens = Math.min(perMinute, bucket.tokens + earned)
    bucket.at = at
    buckets.set(key, bucket)
    return bucket
  }

  /** Takes one token of the seller's group, waiting up to `maxWaitMs` for it. */
  async function take(sellerId: string, group: TrendyolGroup, signal?: AbortSignal) {
    if (signal?.aborted) {
      throw aborted()
    }
    const perMinute = limits[group]
    const key = `${sellerId}:${group}`
    const bucket = refill(key, perMinute)
    if (bucket.tokens >= 1) {
      bucket.tokens -= 1
      return
    }
    const delay = Math.ceil(((1 - bucket.tokens) * MINUTE_MS) / perMinute)
    if (delay > maxWaitMs) {
      throw new ProviderError({
        provider: "trendyol",
        providerCode: "rate_limited",
        retryable: true,
        retryAfterMs: delay,
      })
    }
    // The token is promised now, so callers waiting together queue rather than race
    bucket.tokens -= 1
    try {
      await sleep(delay, signal)
    } catch (error) {
      // An abandoned call hands its promised token back to the callers after it
      bucket.tokens += 1
      throw error
    }
    if (signal?.aborted) {
      bucket.tokens += 1
      throw aborted()
    }
  }

  return { take, limits: Object.freeze({ ...limits }) }
}

export type TrendyolRateLimiter = ReturnType<typeof createRateLimiter>
