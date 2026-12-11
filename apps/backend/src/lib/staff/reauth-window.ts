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
 * The staff app's sessions keep theirs four hours (adr/0094 Ek 2026-12-11
 * §4), under a key of their own: a web window granted after an app one
 * must not shorten the hash's life to a quarter hour.
 *
 * Dropping them all also notes when (the member's epoch, kept as long as a
 * window can live): a proof that started before it and was granted after
 * it (in flight while the change was made) opens nothing (security review
 * 2026-12-07 L3). Redis under the tenant's namespace; process memory
 * without Redis.
 */
export const REAUTH_WINDOW_MS = 15 * 60 * 1000
export const APP_REAUTH_WINDOW_MS = 4 * 60 * 60 * 1000

/** Whose window: a panel (cookie) session's, or a staff app session's. */
export type WindowKind = "web" | "app"

export const windowMsOf = (kind: WindowKind): number =>
  kind === "app" ? APP_REAUTH_WINDOW_MS : REAUTH_WINDOW_MS

export interface WindowEntry {
  /** When the proof that opened it started (ms). */
  provedAt: number
  /** When it closes (ms). */
  until: number
}

export interface ReauthWindowStore {
  /** Opens (or opens afresh) the session's window for a proof that started at `provedAt`. */
  grant: (userId: string, session: string, provedAt: number, kind?: WindowKind) => Promise<void>
  /** The session's window, or null when it has none. */
  entry: (userId: string, session: string, kind?: WindowKind) => Promise<WindowEntry | null>
  /** When the member's windows were last all closed (ms), or null. */
  epoch: (userId: string) => Promise<number | null>
  /** Closes one session's window. */
  endSession: (userId: string, session: string, kind?: WindowKind) => Promise<void>
  /** Closes every window the member has, web and app, and notes when. */
  endAll: (userId: string, now?: number) => Promise<void>
}

const encode = (provedAt: number, kind: WindowKind) =>
  `${String(provedAt)}:${String(provedAt + windowMsOf(kind))}`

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
  const key = (userId: string, kind: WindowKind = "web") =>
    kind === "app" ? `${prefix}reauth-window-app:${userId}` : `${prefix}reauth-window:${userId}`
  const epochKey = (userId: string) => `${prefix}reauth-window-epoch:${userId}`
  return {
    grant: async (userId, session, provedAt, kind = "web") => {
      const ttl = Math.max(1, provedAt + windowMsOf(kind) - Date.now())
      // The hash lives as long as its newest window; each entry holds its own end
      await redis
        .multi()
        .hset(key(userId, kind), session, encode(provedAt, kind))
        .pexpire(key(userId, kind), ttl)
        .exec()
    },
    entry: async (userId, session, kind = "web") =>
      decode(await redis.hget(key(userId, kind), session)),
    epoch: async (userId) => numberOr(await redis.get(epochKey(userId))),
    endSession: async (userId, session, kind = "web") => {
      await redis.hdel(key(userId, kind), session)
    },
    endAll: async (userId, now = Date.now()) => {
      // The epoch outlives any proof in flight (seconds); a quarter hour is ample
      await redis
        .multi()
        .del(key(userId, "web"), key(userId, "app"))
        .set(epochKey(userId), String(now), "PX", REAUTH_WINDOW_MS)
        .exec()
    },
  }
}

export function createMemoryReauthWindowStore(): ReauthWindowStore {
  const windows = new Map<string, Map<string, string>>()
  const epochs = new Map<string, number>()
  const slot = (userId: string, kind: WindowKind) => `${kind}:${userId}`
  return {
    grant: (userId, session, provedAt, kind = "web") => {
      const mine = windows.get(slot(userId, kind)) ?? new Map<string, string>()
      mine.set(session, encode(provedAt, kind))
      windows.set(slot(userId, kind), mine)
      return Promise.resolve()
    },
    entry: (userId, session, kind = "web") =>
      Promise.resolve(decode(windows.get(slot(userId, kind))?.get(session))),
    epoch: (userId) => Promise.resolve(epochs.get(userId) ?? null),
    endSession: (userId, session, kind = "web") => {
      windows.get(slot(userId, kind))?.delete(session)
      return Promise.resolve()
    },
    endAll: (userId, now = Date.now()) => {
      windows.delete(slot(userId, "web"))
      windows.delete(slot(userId, "app"))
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
