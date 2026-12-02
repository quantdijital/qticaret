import type Redis from "ioredis"
import { registerProcessCache } from "../cache/process-caches"
import { parseEnv } from "../env"
import { ProviderError } from "../errors"
import { createRedisClient, shopNamespace } from "../redis"

/**
 * The marketplaces' rate limits (docs/entegrasyonlar/pazaryeri-standardi.md
 * §2, adr/0092 §8): a token bucket per channel, account and group, a
 * minute's count. A call takes a token or waits for one; a wait longer than
 * `maxWaitMs` is not made, the call fails `rate_limited` (retryable) for the
 * job to try again later.
 *
 * The bucket is in Redis, the shop's namespace: the server (the panel's
 * short reads) and the worker (the jobs) are separate processes and a
 * bucket in each would spend the marketplace's limit twice. Without Redis
 * (a developer's machine, tests) it is the process's.
 */

export interface BucketStore {
  /**
   * Takes a token, or promises the next one: the wait before it may be
   * used (0 = now). A wait longer than `maxWaitMs` takes nothing and is
   * returned as `refusedMs`.
   */
  take: (
    key: string,
    perMinute: number,
    maxWaitMs: number,
    now: number
  ) => Promise<{ waitMs: number } | { refusedMs: number }>
  /** A promised token handed back by a call abandoned while it waited. */
  giveBack: (key: string, perMinute: number) => Promise<void>
}

const MINUTE_MS = 60_000

export function createMemoryBucketStore(): BucketStore {
  const buckets = new Map<string, { tokens: number; at: number }>()
  return {
    take: (key, perMinute, maxWaitMs, now) => {
      const bucket = buckets.get(key) ?? { tokens: perMinute, at: now }
      if (now > bucket.at) {
        bucket.tokens = Math.min(
          perMinute,
          bucket.tokens + ((now - bucket.at) * perMinute) / MINUTE_MS
        )
        bucket.at = now
      }
      buckets.set(key, bucket)
      const waitMs =
        bucket.tokens >= 1 ? 0 : Math.ceil(((1 - bucket.tokens) * MINUTE_MS) / perMinute)
      if (waitMs > maxWaitMs) {
        return Promise.resolve({ refusedMs: waitMs })
      }
      // Promised now, so callers waiting together queue rather than race
      bucket.tokens -= 1
      return Promise.resolve({ waitMs })
    },
    giveBack: (key, perMinute) => {
      const bucket = buckets.get(key)
      if (bucket) {
        bucket.tokens = Math.min(perMinute, bucket.tokens + 1)
      }
      return Promise.resolve()
    },
  }
}

// The same refill and promise as the memory store, atomically for every process
const TAKE_SCRIPT = `
local now = tonumber(ARGV[1])
local per = tonumber(ARGV[2])
local maxWait = tonumber(ARGV[3])
local held = redis.call("HMGET", KEYS[1], "t", "at")
local tokens = tonumber(held[1]) or per
local at = tonumber(held[2]) or now
if now > at then
  tokens = math.min(per, tokens + (now - at) * per / 60000)
  at = now
end
local wait = 0
if tokens < 1 then
  wait = math.ceil((1 - tokens) * 60000 / per)
end
if wait > maxWait then
  redis.call("HSET", KEYS[1], "t", tostring(tokens), "at", tostring(at))
  redis.call("PEXPIRE", KEYS[1], 120000)
  return -wait
end
redis.call("HSET", KEYS[1], "t", tostring(tokens - 1), "at", tostring(at))
redis.call("PEXPIRE", KEYS[1], 120000 + wait)
return wait
`

const GIVE_BACK_SCRIPT = `
local tokens = tonumber(redis.call("HGET", KEYS[1], "t"))
if tokens then
  redis.call("HSET", KEYS[1], "t", tostring(math.min(tonumber(ARGV[1]), tokens + 1)))
end
return 0
`

type BucketRedis = Redis & {
  mpTake: (key: string, now: number, per: number, maxWait: number) => Promise<number>
  mpGiveBack: (key: string, per: number) => Promise<number>
}

export function createRedisBucketStore(client: () => Redis, prefix: string): BucketStore {
  let defined: BucketRedis | undefined
  const redis = (): BucketRedis => {
    if (!defined) {
      const raw = client() as BucketRedis
      raw.defineCommand("mpTake", { numberOfKeys: 1, lua: TAKE_SCRIPT })
      raw.defineCommand("mpGiveBack", { numberOfKeys: 1, lua: GIVE_BACK_SCRIPT })
      defined = raw
    }
    return defined
  }
  return {
    take: async (key, perMinute, maxWaitMs, now) => {
      const wait = await redis().mpTake(`${prefix}${key}`, now, perMinute, maxWaitMs)
      return wait < 0 ? { refusedMs: -wait } : { waitMs: wait }
    },
    giveBack: async (key, perMinute) => {
      await redis().mpGiveBack(`${prefix}${key}`, perMinute)
    },
  }
}

let shared: BucketStore | undefined
registerProcessCache(() => {
  shared = undefined
})

/** The shop's buckets: Redis when it is set, except in tests, which keep their own process's. */
export function sharedBucketStore(): BucketStore {
  if (shared) {
    return shared
  }
  const env = parseEnv()
  if (env.REDIS_URL === undefined || env.NODE_ENV === "test") {
    shared = createMemoryBucketStore()
    return shared
  }
  const url = env.REDIS_URL
  let client: Redis | undefined
  shared = createRedisBucketStore(
    () => (client ??= createRedisClient(url, "marketplace_rate")),
    `qt:mp:${shopNamespace(env)}:rate:`
  )
  return shared
}

/** A marketplace's group and its calls a minute (`MarketplaceAdapter.rateLimits`). */
export interface RateGroup {
  group: string
  perMinute: number
}

export interface RateLimiterOptions<G extends string> {
  limits?: Partial<Record<G, number>>
  /** The longest a call waits for a token; longer fails `rate_limited`. */
  maxWaitMs?: number
  now?: () => number
  /** Waits `ms`; rejects as soon as `signal` aborts (security review D1). */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  /** Where the buckets are: the process's unless given (`sharedBucketStore` in a client). */
  store?: BucketStore
}

const abortedFor = (provider: string) => () =>
  new ProviderError({ provider, providerCode: "aborted", retryable: false })

/** A timer that an abort clears at once, so a cancelled call does not sit out its wait. */
export const abortableWait = (ms: number, signal?: AbortSignal, provider = "marketplace") =>
  new Promise<void>((resolve, reject) => {
    const aborted = abortedFor(provider)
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

/**
 * A channel's limiter: `take(account, group)` before every call. The key
 * is the channel, the account (the seller's number) and the group.
 */
export function createChannelLimiter<G extends string>(
  provider: string,
  defaults: Readonly<Record<G, number>>,
  options: RateLimiterOptions<G> = {}
) {
  const limits = { ...defaults, ...options.limits } as Record<G, number>
  for (const [group, perMinute] of Object.entries<number>(limits)) {
    if (!Number.isInteger(perMinute) || perMinute < 1) {
      throw new Error(`${provider} rate limit: ${group} must be a positive integer`)
    }
  }
  const maxWaitMs = options.maxWaitMs ?? 15_000
  const now = options.now ?? Date.now
  const sleep = options.sleep ?? ((ms, signal) => abortableWait(ms, signal, provider))
  const store = options.store ?? createMemoryBucketStore()
  const aborted = abortedFor(provider)

  async function take(account: string, group: G, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) {
      throw aborted()
    }
    const perMinute = limits[group]
    const key = `${provider}:${account}:${group}`
    const outcome = await store.take(key, perMinute, maxWaitMs, now())
    if ("refusedMs" in outcome) {
      throw new ProviderError({
        provider,
        providerCode: "rate_limited",
        retryable: true,
        retryAfterMs: outcome.refusedMs,
      })
    }
    if (outcome.waitMs === 0) {
      return
    }
    try {
      await sleep(outcome.waitMs, signal)
    } catch (error) {
      // An abandoned call hands its promised token back to the callers after it
      await store.giveBack(key, perMinute)
      throw error
    }
    if (signal?.aborted) {
      await store.giveBack(key, perMinute)
      throw aborted()
    }
  }

  const groups: RateGroup[] = Object.entries<number>(limits).map(([group, perMinute]) => ({
    group,
    perMinute,
  }))
  return { take, limits: Object.freeze({ ...limits }), groups }
}
