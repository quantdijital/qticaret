import type Redis from "ioredis"
import { parseEnv } from "../env"
import { createRedisClient, shopNamespace } from "../redis"
import { registerProcessCache } from "../cache/process-caches"

/**
 * The step-up window (adr/0040 Ek 2026-12-07): once a staff member proved
 * themselves again in a panel session, that session is not asked again
 * for a quarter of an hour. Fixed from the proof: using it never extends
 * it. Kept per member, one entry per session (its id's keyed hash), so a
 * sign-out drops one and a password, 2FA or role change drops them all.
 *
 * Dropping them all also notes when (the member's epoch, kept as long as a
 * window can live): a proof that started before it and was granted after
 * it (in flight while the change was made) opens nothing (security review
 * 2026-12-07 L3). Redis under the tenant's namespace; process memory
 * without Redis.
 */
export const REAUTH_WINDOW_MS = 15 * 60 * 1000

export interface WindowEntry {
  /** When the proof that opened it started (ms). */
  provedAt: number
  /** When it closes (ms). */
  until: number
}

export interface ReauthWindowStore {
  /** Opens (or opens afresh) the session's window for a proof that started at `provedAt`. */
  grant: (userId: string, session: string, provedAt: number) => Promise<void>
  /** The session's window, or null when it has none. */
  entry: (userId: string, session: string) => Promise<WindowEntry | null>
  /** When the member's windows were last all closed (ms), or null. */
  epoch: (userId: string) => Promise<number | null>
  /** Closes one session's window. */
  endSession: (userId: string, session: string) => Promise<void>
  /** Closes every window the member has, and notes when. */
  endAll: (userId: string, now?: number) => Promise<void>
}

const encode = (provedAt: number) => `${String(provedAt)}:${String(provedAt + REAUTH_WINDOW_MS)}`

function decode(raw: string | null | undefined): WindowEntry | null {
  const [proved, until] = (raw ?? "").split(":").map(Number)
  return proved !== undefined &&
    until !== undefined &&
    Number.isFinite(proved) &&
    Number.isFinite(until)
    ? { provedAt: proved, until }
    : null
}

const numberOr = (raw: string | null): number | null => {
  const value = raw === null ? NaN : Number(raw)
  return Number.isFinite(value) ? value : null
}

export function createRedisReauthWindowStore(redis: Redis, prefix: string): ReauthWindowStore {
  const key = (userId: string) => `${prefix}reauth-window:${userId}`
  const epochKey = (userId: string) => `${prefix}reauth-window-epoch:${userId}`
  return {
    grant: async (userId, session, provedAt) => {
      const ttl = Math.max(1, provedAt + REAUTH_WINDOW_MS - Date.now())
      // The hash lives as long as its newest window; each entry holds its own end
      await redis
        .multi()
        .hset(key(userId), session, encode(provedAt))
        .pexpire(key(userId), ttl)
        .exec()
    },
    entry: async (userId, session) => decode(await redis.hget(key(userId), session)),
    epoch: async (userId) => numberOr(await redis.get(epochKey(userId))),
    endSession: async (userId, session) => {
      await redis.hdel(key(userId), session)
    },
    endAll: async (userId, now = Date.now()) => {
      await redis
        .multi()
        .del(key(userId))
        .set(epochKey(userId), String(now), "PX", REAUTH_WINDOW_MS)
        .exec()
    },
  }
}

export function createMemoryReauthWindowStore(): ReauthWindowStore {
  const windows = new Map<string, Map<string, string>>()
  const epochs = new Map<string, number>()
  return {
    grant: (userId, session, provedAt) => {
      const mine = windows.get(userId) ?? new Map<string, string>()
      mine.set(session, encode(provedAt))
      windows.set(userId, mine)
      return Promise.resolve()
    },
    entry: (userId, session) => Promise.resolve(decode(windows.get(userId)?.get(session))),
    epoch: (userId) => Promise.resolve(epochs.get(userId) ?? null),
    endSession: (userId, session) => {
      windows.get(userId)?.delete(session)
      return Promise.resolve()
    },
    endAll: (userId, now = Date.now()) => {
      windows.delete(userId)
      epochs.set(userId, now)
      return Promise.resolve()
    },
  }
}

let shared: ReauthWindowStore | undefined
// A store in process memory starts afresh per spec file of a bundled test run
registerProcessCache(() => {
  shared = undefined
})

/** The tenant's store: Redis when configured, else this process's memory. */
export function reauthWindowStore(): ReauthWindowStore {
  if (shared) {
    return shared
  }
  const env = parseEnv()
  shared = env.REDIS_URL
    ? createRedisReauthWindowStore(
        createRedisClient(env.REDIS_URL, "staff_reauth_window"),
        `qt:staff:${shopNamespace(env)}:`
      )
    : createMemoryReauthWindowStore()
  return shared
}
