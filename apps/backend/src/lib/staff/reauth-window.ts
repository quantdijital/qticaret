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
 * Redis under the tenant's namespace; process memory without Redis.
 */
export const REAUTH_WINDOW_MS = 15 * 60 * 1000

export interface ReauthWindowStore {
  /** Opens (or opens afresh) the session's window until `until` (ms). */
  grant: (userId: string, session: string, until: number) => Promise<void>
  /** When the session's window closes (ms), or null when it has none. */
  until: (userId: string, session: string) => Promise<number | null>
  /** Closes one session's window. */
  endSession: (userId: string, session: string) => Promise<void>
  /** Closes every window the member has. */
  endAll: (userId: string) => Promise<void>
}

export function createRedisReauthWindowStore(redis: Redis, prefix: string): ReauthWindowStore {
  const key = (userId: string) => `${prefix}reauth-window:${userId}`
  return {
    grant: async (userId, session, until) => {
      const ttl = Math.max(1, until - Date.now())
      // The hash lives as long as its newest window; each entry holds its own end
      await redis.multi().hset(key(userId), session, String(until)).pexpire(key(userId), ttl).exec()
    },
    until: async (userId, session) => {
      const raw = await redis.hget(key(userId), session)
      const until = raw === null ? NaN : Number(raw)
      return Number.isFinite(until) ? until : null
    },
    endSession: async (userId, session) => {
      await redis.hdel(key(userId), session)
    },
    endAll: async (userId) => {
      await redis.del(key(userId))
    },
  }
}

export function createMemoryReauthWindowStore(): ReauthWindowStore {
  const windows = new Map<string, Map<string, number>>()
  return {
    grant: (userId, session, until) => {
      const mine = windows.get(userId) ?? new Map<string, number>()
      mine.set(session, until)
      windows.set(userId, mine)
      return Promise.resolve()
    },
    until: (userId, session) => Promise.resolve(windows.get(userId)?.get(session) ?? null),
    endSession: (userId, session) => {
      windows.get(userId)?.delete(session)
      return Promise.resolve()
    },
    endAll: (userId) => {
      windows.delete(userId)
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
